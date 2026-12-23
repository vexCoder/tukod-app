import type {PromptImage} from '@tukod/infra-agent';
import type {
  HeldReason,
  HeldSend,
  ProjectRepository,
  QuestionRepository,
  SessionRecord,
  TagRepository,
  TaskChanges,
  TaskRecord,
  TaskRepository,
  TestCaseRepository,
  WorkflowAgentRecord,
  WorkflowNodeRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import {
  sentPrompt,
  type SendOptions,
  type SentPrompt,
  type TurnEnd,
} from '../sessions/live-session';
import type {SessionService} from '../sessions/session.service';
import {TaskNotFoundError} from '../tasks/task.errors';
import type {TaskService} from '../tasks/task.service';
import type {Leftovers, WorktreeService} from '../tasks/worktree.service';
import {after, workColumn} from '../workflows/column-steps';
import {
  isNodeType,
  OTHER,
  type EventType,
  type TaskStateName,
} from '../workflows/node-types';
import type {Workflow, WorkflowService} from '../workflows/workflow.service';
import type {AgentSessionService} from './agent-session.service';
import type {BoardEvents} from './board-events';
import {fillTemplate, taskValues} from './fill-ins';
import {globOf} from './glob';
import type {Locks} from './locks';
import type {WorkItemTurns} from './work-item-turns';

export interface GraphRunnerDeps {
  projectRepository: ProjectRepository;
  taskRepository: TaskRepository;
  workItemRepository: WorkItemRepository;
  testCaseRepository: TestCaseRepository;
  tagRepository: TagRepository;
  questionRepository: QuestionRepository;
  taskService: TaskService;
  workflowService: WorkflowService;
  sessionService: SessionService;
  agentSessionService: AgentSessionService;
  worktreeService: WorktreeService;
  workItemTurns: WorkItemTurns;
  boardEvents: BoardEvents;
  locks: Locks;
}

/** Who moved a task: the person, the workflow, or an agent. */
export type Mover = 'person' | 'workflow' | 'agent';

/** What an event says, besides its task. */
export interface EventInput {
  /** The column it came from, for a move. */
  from?: string | null;
  /** The column it goes to, for a move. */
  to?: string;
  /** Who moved it, for a move. */
  by?: Mover;
  /** The named agent it came from, for a session's event. */
  agentId?: string | null;
  /** The named agents a comment names with an @. */
  mentions?: string[];
  /** Blanks a Send after it can fill in, like `reply`. */
  values?: Record<string, string>;
  /** Pictures a Send after it sends with its text, like a comment's. */
  images?: PromptImage[];
}

/** How a move went. */
export interface MoveOutcome {
  moved: boolean;
  /** The column the task is in now. */
  columnId: string | null;
  /** Why it was refused, if it was. */
  refusal: string | null;
}

/** A move an agent asked for, made once its turn ends. */
export interface AgentMove {
  taskId: string;
  toColumnId: string;
}

/** How many times a node goes round for one task before the person must step in. */
export const LOOP_LIMIT = 5;

/** How deep moves can set off more moves, one inside another. */
const MOST_NESTED = 20;

/** What the agent that answers a comment is sent. */
const COMMENTED = 'The person commented on {task.key}: {comment}';

/** What one the comment names is sent. */
const COMMENTED_TO_YOU =
  'The person commented on {task.key}, to you: {comment}';

/** What an agent hears after a comment, so it stops only when it is told to. */
const COMMENT_NOTE = '(If this tells you to stop or wait, use pause.)';

/** What one that was working hears after it: it was cut short to read it. */
const CUT_NOTE =
  '(You were interrupted to read this. Answer it, then carry on with what you were doing. If this tells you to stop or wait, use pause instead.)';

/** What a paused one hears after it: a question alone doesn't set it going. */
const PAUSED_NOTE =
  '(You are paused. If this tells you to go on, use resume, then carry on. Otherwise only answer it.)';

/** What one that paused itself is told to go on: what it was told then was to wait. */
const GO_ON = 'Go on with what you were doing on {task.key}.';

/** A run of the graph for one event. */
interface Run {
  board: Workflow;
  task: TaskRecord;
  type: EventType;
  input: EventInput;
  /** Nodes already run for this event: two wires into one node run it once. */
  done: Set<string>;
  /** Only checking whether a move is blocked: nothing that changes anything. */
  checking: boolean;
  refusal: string | null;
  depth: number;
  /** The nodes the task went through, in order: for following it. */
  path: string[];
  /** The agents it sent something to. */
  told: Set<string>;
}

/**
 * Runs a project's workflow for its tasks: when something happens to a task,
 * each event node for it starts a chain, and the task travels along the
 * wires through checks (yes or no) and actions. Agents are only ever told
 * things, as if the person typed them: the workflow moves tasks, the person
 * can always drag them, and an agent's own move is made once its turn ends.
 * A comment is answered whatever the workflow says: by the agents it names,
 * or else the last one on the task. A Send that goes round more than five
 * times for a task without the person stepping in is held back until they
 * say to continue, and so is what a stuck, stopped, paused or waiting agent
 * was told: one thing for each agent. A comment interrupts the agent it is
 * for, which then carries on. A task in a done column is approved once its agents are through and
 * nothing would be lost.
 */
export class GraphRunner {
  private readonly projectRepository: ProjectRepository;
  private readonly taskRepository: TaskRepository;
  private readonly workItemRepository: WorkItemRepository;
  private readonly testCaseRepository: TestCaseRepository;
  private readonly tagRepository: TagRepository;
  private readonly questionRepository: QuestionRepository;
  private readonly taskService: TaskService;
  private readonly workflowService: WorkflowService;
  private readonly sessionService: SessionService;
  private readonly agentSessionService: AgentSessionService;
  private readonly worktreeService: WorktreeService;
  private readonly workItemTurns: WorkItemTurns;
  private readonly boardEvents: BoardEvents;
  private readonly locks: Locks;
  /** Ended turns, and moves of other tasks, still being handled. */
  private readonly handling = new Set<Promise<void>>();
  /** Moves agents asked for, by session, until its turn ends. */
  private readonly agentMoves = new Map<string, AgentMove>();
  /** Sessions whose turn was stopped here, whose end then means nothing. */
  private readonly halted = new Set<string>();
  /** Sessions whose turn a comment cut short: the comment's turn goes on with it. */
  private readonly interrupted = new Set<string>();
  /** Sessions that paused themselves in the turn they are on, and why. */
  private readonly pauses = new Map<string, string>();
  /** Paused sessions told to go on in the turn they are on, by the event they go on with. */
  private readonly resumed = new Map<string, string>();
  /** What was queued for a session as the person stopped it. */
  private readonly dropped = new Map<string, string[]>();

  constructor({
    projectRepository,
    taskRepository,
    workItemRepository,
    testCaseRepository,
    tagRepository,
    questionRepository,
    taskService,
    workflowService,
    sessionService,
    agentSessionService,
    worktreeService,
    workItemTurns,
    boardEvents,
    locks,
  }: GraphRunnerDeps) {
    this.projectRepository = projectRepository;
    this.taskRepository = taskRepository;
    this.workItemRepository = workItemRepository;
    this.testCaseRepository = testCaseRepository;
    this.tagRepository = tagRepository;
    this.questionRepository = questionRepository;
    this.taskService = taskService;
    this.workflowService = workflowService;
    this.sessionService = sessionService;
    this.agentSessionService = agentSessionService;
    this.worktreeService = worktreeService;
    this.workItemTurns = workItemTurns;
    this.boardEvents = boardEvents;
    this.locks = locks;
  }

  /**
   * Starts listening to agents' turns: a named agent's turn that ends turns
   * off what it left on, and sets off its events. Returns a function that
   * stops listening.
   */
  listen(): () => void {
    return this.sessionService.onTurnEnd((session, _, end) => {
      const {taskId, agentId} = session;
      if (taskId === null || agentId === null) return;
      const further = this.workItemTurns.tookFurther(session.id);
      this.handle(() =>
        this.locks.run(graphLock(taskId), () =>
          this.turnEnded(taskId, agentId, session, end, further),
        ),
      );
    });
  }

  /**
   * Picks up after tukod was closed: what an agent was doing then is stopped,
   * for the person to say to go on, unless it waits on an answer. A task in a
   * done column is approved if nothing would be lost.
   */
  async recover(): Promise<void> {
    for (const project of await this.projectRepository.listProjects()) {
      const tasks = await this.taskRepository.listTasksByProject(project.id);
      for (const task of tasks) {
        if (closedReason(task) !== null) continue;
        await this.locks.run(graphLock(task.id), async () => {
          await this.pickUp(task);
          await this.approveIfDone(task.id);
        });
      }
    }
  }

  /**
   * Resolves once every agent turn that has ended has been handled, and the
   * chains it set off run. A Send in them doesn't wait
   * for the agent's turn it starts.
   */
  async settle(): Promise<void> {
    for (;;) {
      await this.sessionService.told();
      if (this.handling.size === 0) return;
      await Promise.all(this.handling);
    }
  }

  /**
   * Runs every chain that starts from an event of this type, for the task.
   * Chains for one task run one after another.
   */
  async fire(taskId: string, type: EventType, input: EventInput) {
    await this.locks.run(graphLock(taskId), () =>
      this.runEvent(taskId, type, input, 0),
    );
  }

  /**
   * Moves the task to the column, unless an On before move chain blocks it.
   * Then every On task moved chain runs. Moved by the person, or to where tasks
   * start, work going on or queued is stopped first, keeping its changes.
   * Moved by the person, an agent only answering a comment goes on. A move
   * into the column it is in does nothing.
   */
  moveTask(
    taskId: string,
    toColumnId: string,
    by: Mover,
  ): Promise<MoveOutcome> {
    return this.locks.run(graphLock(taskId), () =>
      this.move(taskId, toColumnId, by, 0),
    );
  }

  /** Keeps a move an agent asked for until the turn it is on ends. */
  moveAfterTurn(sessionId: string, move: AgentMove): void {
    this.agentMoves.set(sessionId, move);
  }

  /**
   * Why moving the task to the column would be refused, by trying the
   * chains without changing anything. `null` if it would not be.
   */
  async checkMove(
    task: TaskRecord,
    toColumnId: string,
    by: Mover,
  ): Promise<string | null> {
    const closed = closedReason(task);
    if (closed !== null) return closed;
    const board = await this.workflowService.boardOf(task.projectId);
    if (board === null) return null;
    const run = newRun(
      board,
      task,
      'before_task_moved',
      {from: task.columnId, to: toColumnId, by},
      true,
      0,
    );
    for (const node of eventNodes(board, run.type)) {
      await this.walk(run, node);
      if (run.refusal !== null) return run.refusal;
    }
    return null;
  }

  /** Why each of the board's columns would refuse the task, by column. */
  async refusals(
    task: TaskRecord,
    by: Mover,
  ): Promise<Record<string, string | null>> {
    const out: Record<string, string | null> = {};
    for (const column of await this.workflowService.columnsOf(task.projectId)) {
      out[column.id] =
        column.id === task.columnId
          ? null
          : await this.checkMove(task, column.id, by);
    }
    return out;
  }

  /**
   * The named agent that answers a comment on the task that names none: one
   * working on it now, or else the last one that was told something, or else
   * the workflow's first. `null` once it's approved or cancelled, or with no
   * agents.
   */
  async answererOf(task: TaskRecord): Promise<WorkflowAgentRecord | null> {
    const board = await this.workflowService.boardOf(task.projectId);
    if (board === null || closedReason(task) !== null) return null;
    const last = board.agents.find(a => a.id === task.lastAgentId);
    const busy = (await this.agentSessions(task.id))
      .filter(isBusy)
      .flatMap(s => board.agents.find(a => a.id === s.agentId) ?? []);
    if (last && (busy.length === 0 || busy.includes(last))) return last;
    return busy[0] ?? board.agents[0] ?? null;
  }

  /**
   * The person stepped in: the task's loop counts start again, so its nodes
   * can go round five more times.
   */
  async personActed(taskId: string): Promise<void> {
    const task = await this.taskRepository.getTask(taskId);
    if (task === null || Object.keys(task.sendCounts).length === 0) return;
    await this.taskRepository.updateTask(taskId, {sendCounts: {}});
  }

  /**
   * Has the task's work gone on with, for the person: by moving it to the
   * column its work is done in, or, there already, by telling its agent again
   * unless one is at it: one only answering a comment isn't. A task that hasn't started stays where it is.
   */
  startWork(taskId: string): Promise<MoveOutcome> {
    return this.locks.run(graphLock(taskId), async () => {
      const task = await this.task(taskId);
      const {columnId} = task;
      const board = await this.workflowService.boardOf(task.projectId);
      const stays = {moved: false, columnId, refusal: null};
      const closed = closedReason(task);
      if (closed !== null) return {...stays, refusal: closed};
      const now = board?.columns.find(c => c.id === columnId);
      if (board === null || now?.category === 'unstarted') return stays;
      const work = workColumn(board);
      if (work === null) {
        return {
          ...stays,
          refusal:
            'No column of the workflow has an agent told to do its work.',
        };
      }
      if (work.id !== columnId) {
        return this.move(taskId, work.id, 'person', 0);
      }
      if (!(await this.atWork(taskId))) {
        await this.change(taskId, {heldSends: []});
        await this.runEvent(
          taskId,
          'task_moved',
          {from: columnId, to: work.id, by: 'person'},
          0,
        );
      }
      return stays;
    });
  }

  /**
   * The person stops one of the task's agents: its changes stay, and it goes
   * on only once they say. Resolves once it has stopped and can be told to.
   * Does nothing if it isn't at anything.
   */
  async stopAgent(taskId: string, agentId: string): Promise<void> {
    const session = await this.sessionOf(taskId, agentId);
    if (session === null || !isBusy(session)) return;
    // Told to go on, it hears what was still to come too.
    if (session.queued.length > 0) {
      this.dropped.set(
        session.id,
        session.queued.map(prompt => prompt.text),
      );
    }
    const over = this.sessionService.afterTurn(session.id);
    await this.sessionService.stop(session.id);
    await over;
    await this.settle();
  }

  /**
   * Has an agent that stopped go on, by telling it the same again. Resolves
   * with why it can't, or `null`.
   */
  continueAgent(taskId: string, agentId: string): Promise<string | null> {
    return this.locks.run(graphLock(taskId), () => this.goOn(taskId, agentId));
  }

  /** An agent was told to stop or wait: it is paused once its turn ends. */
  pause(sessionId: string, reason: string): void {
    this.resumed.delete(sessionId);
    this.pauses.set(sessionId, reason.trim());
  }

  /**
   * A paused agent was told to go on: it isn't paused anymore, and what it
   * does from here is work. Resolves with what it was told before it stopped,
   * or `null` if it wasn't paused.
   */
  resume(
    taskId: string,
    agentId: string,
    sessionId: string,
  ): Promise<string | null> {
    return this.locks.run(graphLock(taskId), async () => {
      const paused = this.pauses.delete(sessionId);
      const held = await this.release(taskId, agentId);
      if (held === null && !paused) return null;
      this.resumed.set(sessionId, workEvent(held?.event));
      return held?.text ?? '';
    });
  }

  /**
   * An agent's question was taken back with no answer: it is paused, and told
   * so once the person says to go on.
   */
  async unanswered(
    taskId: string,
    agentId: string,
    {text, event}: {text: string; event: string | null},
  ): Promise<void> {
    await this.locks.run(graphLock(taskId), async () => {
      const session = await this.sessionOf(taskId, agentId);
      if (session !== null) await this.workItemTurns.stop(taskId, session.id);
      await this.keep(taskId, {
        nodeId: null,
        agentId,
        text,
        event: workEvent(event),
        why: 'unanswered',
      });
    });
  }

  /** An agent was told what it waited for: it isn't stopped anymore. */
  async answered(taskId: string, agentId: string): Promise<void> {
    await this.locks.run(graphLock(taskId), () =>
      this.release(taskId, agentId),
    );
  }

  /**
   * The task's last open question was answered or taken back: agents that
   * waited for it go on.
   */
  questionsSettled(taskId: string): Promise<void> {
    return this.locks.run(graphLock(taskId), async () => {
      if (!(await this.asked(taskId))) {
        for (const {why, agentId} of (await this.task(taskId)).heldSends) {
          if (why === 'waits') await this.goOn(taskId, agentId);
        }
      }
      await this.approveIfDone(taskId);
    });
  }

  /**
   * Stops everything going on for the task: its agents' turns, and the work
   * item that is on, which keeps its changes and goes back to do.
   */
  halt(taskId: string): Promise<void> {
    return this.locks.run(graphLock(taskId), () => this.stopWork(taskId));
  }

  /** Approves a task in a done column, whatever would be lost. */
  approveAnyway(taskId: string): Promise<boolean> {
    return this.locks.run(graphLock(taskId), async () => {
      if (!(await this.isDone(await this.task(taskId)))) return false;
      await this.approve(taskId);
      return true;
    });
  }

  /** Runs `work` on its own, so `settle` can wait for it. */
  private handle(work: () => Promise<unknown>): void {
    const handling: Promise<void> = work()
      .then(
        () => {},
        () => {},
      )
      .finally(() => this.handling.delete(handling));
    this.handling.add(handling);
  }

  /** Tells the agent what was held back for it again. */
  private async goOn(taskId: string, agentId: string): Promise<string | null> {
    const task = await this.task(taskId);
    const closed = closedReason(task);
    if (closed !== null) return closed;
    const held = task.heldSends.find(h => h.agentId === agentId);
    const board = await this.workflowService.boardOf(task.projectId);
    if (board === null || held === undefined) return null;
    const agent = board.agents.find(a => a.id === agentId);
    if (!agent) {
      return 'The workflow no longer has the agent it was for. Move the task instead.';
    }
    await this.release(taskId, agentId);
    await this.change(taskId, {
      sendCounts: held.nodeId === null ? {} : {[held.nodeId]: 1},
    });
    await this.log(taskId, 'kept_going', {agent: agent.name});
    await this.tell(
      task,
      agent,
      held.text,
      held.nodeId,
      held.event ?? null,
      held.images,
    );
    return null;
  }

  /** Stops what the task's agents were doing when tukod was closed. */
  private async pickUp(task: TaskRecord): Promise<void> {
    const on = await this.workItemTurns.on(task.id);
    const waits =
      on !== null &&
      (await this.asked(task.id, q => q.workItemId === on.item.id));
    if (on && !waits) await this.workItemTurns.stop(task.id);
    for (const session of await this.agentSessions(task.id)) {
      if (session.clearedAt !== null) continue;
      const last = await this.sessionService.latestEvent(session.id, [
        'prompt',
        'stop',
        'failed',
      ]);
      // A turn it was on never ended.
      if (last?.type !== 'prompt') continue;
      // What it asked in it is answered to it, and it goes on from there.
      const asked = await this.asked(
        task.id,
        q => q.sessionId === session.id && q.createdAt >= last.createdAt,
      );
      if (asked) continue;
      const held = await this.hold(
        task.id,
        session,
        sentPrompt(last.data),
        'stopped',
        {message: 'tukod was closed'},
      );
      if (!held && on?.sessionId !== session.id) continue;
      await this.log(task.id, 'turn_stuck', {
        message:
          on && on.sessionId === session.id
            ? `tukod was closed while W${on.item.number} was being done.`
            : 'tukod was closed while an agent was working.',
      });
    }
  }

  /** A named agent's turn ended. */
  private async turnEnded(
    taskId: string,
    agentId: string,
    session: SessionRecord,
    end: TurnEnd,
    /** It finished a work item in it, or asked for changes. */
    further: boolean,
  ): Promise<void> {
    // Stopped by a move, or by the task going: whoever stopped it saw to it.
    if (this.halted.delete(session.id)) return;
    const task = await this.taskRepository.getTask(taskId);
    if (task === null) return;
    const board = await this.workflowService.boardOf(task.projectId);
    const agent = board?.agents.find(a => a.id === agentId)?.name ?? 'An agent';
    this.boardEvents.changed(taskId);

    const stopped = end.stopReason === 'cancelled';
    const cut = this.interrupted.delete(session.id);
    if (cut && stopped) {
      // The comment's turn goes on with it, its work item and its move.
      if (further) this.workItemTurns.gotFurther(session.id);
      return;
    }
    const pausedFor = this.pauses.get(session.id);
    this.pauses.delete(session.id);
    // A comment that told a paused agent to go on has it work again.
    const resumed = this.resumed.get(session.id);
    this.resumed.delete(session.id);
    const queued = this.dropped.get(session.id) ?? [];
    this.dropped.delete(session.id);
    const work = isWork(end.cause) || resumed !== undefined;
    const event = resumed ?? end.cause.event;

    if (end.stopReason !== 'end_turn' || pausedFor !== undefined) {
      this.agentMoves.delete(session.id);
      // What it got further counts once it goes on and is through.
      if (further) this.workItemTurns.gotFurther(session.id);
      const failed = end.stopReason !== 'end_turn' && !stopped;
      const reason = failed ? reasonOf(end) : (pausedFor ?? '');
      const item = await this.workItemTurns.stop(taskId, session.id);
      const why = failed
        ? 'failed'
        : pausedFor === undefined
          ? 'stopped'
          : 'told';
      const held =
        why === 'told'
          ? await this.keep(taskId, {
              nodeId: null,
              agentId,
              text: await this.goOnText(task),
              event: workEvent(event),
              why,
              ...(reason !== '' && {message: reason}),
            })
          : await this.hold(
              taskId,
              session,
              {...end.prompt, text: [end.prompt.text, ...queued].join('\n\n')},
              why,
              {event, ...(failed && {message: reason})},
            );
      // The person's own message to it failing is theirs to see and resend.
      if (item || held) {
        await this.log(taskId, failed ? 'turn_stuck' : 'work_stopped', {
          agent,
          why,
          message: failed
            ? reason
            : why === 'told'
              ? `${agent} paused${reason === '' ? '.' : `: ${reason}`}`
              : `${agent} was stopped.`,
        });
      }
      if (failed) {
        await this.runEvent(
          taskId,
          'session_stuck',
          {agentId, values: {reason, agent}},
          0,
        );
      }
      if (work) await this.finished(taskId, agentId, session.id, agent);
      return;
    }

    // A question it asked in this turn: it goes on once that is answered.
    const questions = await this.questionRepository.listQuestionsByTask(taskId);
    const asked = questions.some(
      q => q.sessionId === session.id && q.createdAt >= end.startedAt,
    );
    if (asked) {
      // What it got further counts once it goes on and is through.
      if (further) this.workItemTurns.gotFurther(session.id);
      if (work) await this.finished(taskId, agentId, session.id, agent);
      return;
    }
    // Left on, a work item isn't done. One it has a question about waits.
    const on = await this.workItemTurns.on(taskId);
    const open = questions.filter(q => q.answeredAt === null);
    if (on && !open.some(q => q.workItemId === on.item.id)) {
      await this.workItemTurns.stop(taskId, session.id);
    }
    const move = this.agentMoves.get(session.id);
    this.agentMoves.delete(session.id);
    let moved = false;
    if (move && move.taskId === taskId) {
      ({moved} = await this.move(taskId, move.toColumnId, 'agent', 0, agent));
    }
    // Told to do work, it got none further while a question is open: it waits
    // for the answer, rather than being told to go on again and again.
    if (
      work &&
      !further &&
      !moved &&
      open.length > 0 &&
      (await this.workLeft(taskId))
    ) {
      await this.hold(taskId, session, end.prompt, 'waits', {event});
      await this.finished(taskId, agentId, session.id, agent);
      return;
    }
    // Work got further in answer to a comment counts too, unless the agent
    // moved the task: then what happens there goes on with it. While it waits
    // on the person, that isn't yet.
    const waits = open.some(q => q.sessionId === session.id);
    if (!work && further && !moved && waits) {
      this.workItemTurns.gotFurther(session.id);
    } else if (work || (further && !moved)) {
      await this.finished(taskId, agentId, session.id, agent);
    }
    await this.approveIfDone(taskId);
  }

  /** An agent at the task's work stopped, whatever for: its events go off. */
  private async finished(
    taskId: string,
    agentId: string,
    sessionId: string,
    agent: string,
  ): Promise<void> {
    const reply = await this.sessionService.latestEvent(sessionId, ['message']);
    await this.runEvent(
      taskId,
      'session_finished',
      {agentId, values: {reply: textIn(reply?.data), agent}},
      0,
    );
  }

  /** What one that paused itself is told once it goes on. */
  private async goOnText(task: TaskRecord): Promise<string> {
    const project = await this.projectRepository.getProject(task.projectId);
    return project === null
      ? GO_ON
      : fillTemplate(GO_ON, taskValues(project, task));
  }

  /** What agents got further before no longer sets anything off. */
  private async forgetFurther(taskId: string): Promise<void> {
    for (const {id, status} of await this.agentSessions(taskId)) {
      // One at it now has its turn's end to say so.
      if (status === 'idle') this.workItemTurns.tookFurther(id);
    }
  }

  /** Whether the task has a work item still to do. */
  private async workLeft(taskId: string): Promise<boolean> {
    const items = await this.workItemRepository.listWorkItemsByTask(taskId);
    return items.some(item => item.status !== 'done');
  }

  private async runEvent(
    taskId: string,
    type: EventType,
    input: EventInput,
    depth: number,
  ): Promise<void> {
    if (depth > MOST_NESTED) return;
    const task = await this.taskRepository.getTask(taskId);
    if (task === null || closedReason(task) !== null) return;
    const board = await this.workflowService.boardOf(task.projectId);
    if (board === null) return;
    const run = newRun(board, task, type, input, false, depth);
    // Whoever a comment is for answers it, whatever the workflow does too.
    const answer = type === 'comment_added' ? await this.answers(run) : [];
    await this.follow(run, eventNodes(board, type));
    for (const {agent, text} of answer) {
      if (!run.told.has(agent.id)) await this.sendText(run, null, agent, text);
    }
  }

  /** Who answers a comment, and what each is sent. */
  private async answers(
    run: Run,
  ): Promise<Array<{agent: WorkflowAgentRecord; text: string}>> {
    const named = run.board.agents.filter(a =>
      run.input.mentions?.includes(a.id),
    );
    if (named.length > 0) {
      return named.map(agent => ({agent, text: COMMENTED_TO_YOU}));
    }
    const agent = await this.answererOf(run.task);
    return agent === null ? [] : [{agent, text: COMMENTED}];
  }

  /** Runs nodes and what comes after them, and keeps the way they went. */
  private async follow(run: Run, nodes: WorkflowNodeRecord[]): Promise<void> {
    for (const node of nodes) await this.walk(run, node);
    // Kept in its story, so the editor can light up the way it went.
    const went = run.path.some(
      id => run.board.nodes.find(n => n.id === id)?.kind !== 'event',
    );
    if (went) {
      await this.log(run.task.id, 'workflow_ran', {
        event: run.type,
        nodes: run.path,
      });
    }
  }

  private async move(
    taskId: string,
    toColumnId: string,
    by: Mover,
    depth: number,
    /** The agent that moved it, by name. */
    agent?: string,
  ): Promise<MoveOutcome> {
    const task = await this.taskRepository.getTask(taskId);
    if (task === null) return {moved: false, columnId: null, refusal: null};
    const columns = await this.workflowService.columnsOf(task.projectId);
    const from = columns.find(c => c.id === task.columnId) ?? null;
    const to = columns.find(c => c.id === toColumnId);
    if (!to || to.id === task.columnId) {
      return {moved: false, columnId: task.columnId, refusal: null};
    }
    const how = {
      from: from?.name ?? null,
      to: to.name,
      by,
      ...(agent !== undefined && {agent}),
    };
    const refusal = await this.checkMove(task, to.id, by);
    if (refusal !== null) {
      await this.log(taskId, 'move_refused', {...how, message: refusal});
      return {moved: false, columnId: task.columnId, refusal};
    }
    if (to.category === 'unstarted') await this.stopWork(taskId);
    else if (by === 'person' && (await this.atWork(taskId))) {
      await this.stopWork(taskId, {onlyWork: true});
    }
    await this.change(taskId, {
      columnId: to.id,
      ...(by !== 'workflow' && {heldSends: []}),
    });
    if (by !== 'workflow') await this.forgetFurther(taskId);
    await this.log(taskId, 'moved', {
      ...how,
      colors: {from: from?.color ?? null, to: to.color},
    });
    await this.runEvent(
      taskId,
      'task_moved',
      {from: from?.id ?? null, to: to.id, by},
      depth + 1,
    );
    await this.approveIfDone(taskId);
    return {moved: true, columnId: to.id, refusal: null};
  }

  /**
   * Runs a node and what is wired after it, breadth first. Each node runs at
   * most once for the event.
   */
  private async walk(run: Run, start: WorkflowNodeRecord): Promise<void> {
    const queue: WorkflowNodeRecord[] = [start];
    while (queue.length > 0) {
      const node = queue.shift() as WorkflowNodeRecord;
      if (run.done.has(node.id)) continue;
      run.done.add(node.id);
      const port = await this.runNode(run, node);
      if (port !== null || node.kind === 'action') run.path.push(node.id);
      if (port === null || run.refusal !== null) continue;
      queue.push(...after(run.board, node, port));
    }
  }

  /** Runs one node; says which way out to follow, or `null` to stop. */
  private async runNode(
    run: Run,
    node: WorkflowNodeRecord,
  ): Promise<string | null> {
    if (!isNodeType(node.type)) return null;
    const config = node.config;
    if (node.kind === 'action' && run.checking) {
      if (node.type === 'refuse') run.refusal = await this.reasonFor(run, node);
      return null;
    }
    switch (node.type) {
      // Events: their settings filter what they hear.
      case 'session_finished':
      case 'session_stuck':
      case 'question_asked':
        return typeof config.agentId === 'string' &&
          config.agentId !== run.input.agentId
          ? null
          : 'out';
      case 'task_created':
      case 'before_task_moved':
      case 'task_moved':
      case 'comment_added':
        return 'out';

      // Switches: out by the choice it is, if it is ticked.
      case 'column_is': {
        const at = await this.columnFor(run, config.which);
        return at !== null && list(config.columnIds).includes(at) ? at : OTHER;
      }
      case 'task_is': {
        const state = await this.stateOf(run.task.id, run.input.agentId);
        return list(config.states).includes(state) ? state : OTHER;
      }

      // Conditions.
      case 'moved_by':
      case 'agent_is':
      case 'work_items_done':
      case 'test_cases_pass':
      case 'has_tag':
      case 'touches_files':
      case 'column_has_room':
        return (await this.condition(run, node)) ? 'yes' : 'no';

      // Actions.
      case 'refuse':
        return null;
      case 'send':
        await this.send(run, node);
        return 'out';
      case 'move':
        await this.moveAction(run, node);
        return 'out';
      case 'clear_session': {
        const agent = run.board.agents.find(a => a.id === config.agentId);
        if (agent) {
          await this.agentSessionService.clearSession(run.task, agent);
          this.boardEvents.changed(run.task.id);
        }
        return 'out';
      }
    }
  }

  private async condition(
    run: Run,
    node: WorkflowNodeRecord,
  ): Promise<boolean> {
    const config = node.config;
    const {task} = run;
    const {by, agentId} = run.input;
    const items = () =>
      this.workItemRepository.listWorkItemsByTask(run.task.id);
    switch (node.type) {
      case 'moved_by':
        return by !== undefined && by === config.by;
      case 'agent_is':
        return (
          typeof agentId === 'string' && list(config.agentIds).includes(agentId)
        );
      case 'work_items_done': {
        const all = await items();
        return all.length > 0 && all.every(item => item.status === 'done');
      }
      case 'test_cases_pass': {
        const cases = (
          await Promise.all(
            (await items()).map(item =>
              this.testCaseRepository.listTestCasesByWorkItem(item.id),
            ),
          )
        ).flat();
        const passed = cases.filter(c => c.status === 'passed').length;
        const atLeast =
          typeof config.atLeast === 'number' ? config.atLeast : cases.length;
        return passed >= atLeast;
      }
      case 'has_tag': {
        const wanted = list(config.tags).map(tag => tag.trim().toLowerCase());
        const tagIds = new Set((await items()).flatMap(item => item.tagIds));
        for (const tagId of tagIds) {
          const tag = await this.tagRepository.getTag(tagId);
          if (tag && wanted.includes(tag.name.toLowerCase())) return true;
        }
        return false;
      }
      case 'touches_files': {
        const globs = list(config.patterns).map(globOf);
        const files = await this.worktreeService
          .changedFiles(task.id)
          .catch(() => []);
        return files.some(file => globs.some(matches => matches(file)));
      }
      case 'column_has_room': {
        if (typeof config.columnId !== 'string') return false;
        const max = typeof config.max === 'number' ? config.max : 0;
        const there = (
          await this.taskRepository.listTasksByColumn(config.columnId)
        ).filter(
          t =>
            // Every project on the workflow has its own board.
            t.projectId === task.projectId &&
            t.id !== task.id &&
            closedReason(t) === null,
        );
        return there.length < max;
      }
      default:
        return false;
    }
  }

  /** The column a check is about: where the task moves from or to, or is. */
  private async columnFor(
    {task, input, checking}: Run,
    which: unknown,
  ): Promise<string | null> {
    if (which === 'from') return input.from ?? null;
    if (which === 'to') return input.to ?? null;
    if (checking) return task.columnId;
    // Where it is now: a Move earlier in the chain may have moved it.
    return (await this.taskRepository.getTask(task.id))?.columnId ?? null;
  }

  /**
   * What the task's agents are doing now; with an agent, only that one, whose
   * answering a comment isn't work. Waiting on the person comes first, and
   * one that works before one that is paused.
   */
  async stateOf(
    taskId: string,
    agentId?: string | null,
  ): Promise<TaskStateName> {
    const only = agentId ?? null;
    const sessions = (await this.agentSessions(taskId)).filter(
      s => s.clearedAt === null && (only === null || s.agentId === only),
    );
    const held = (
      (await this.taskRepository.getTask(taskId))?.heldSends ?? []
    ).filter(h => only === null || h.agentId === only);
    const asks = await this.asked(
      taskId,
      q =>
        q.sessionId !== null &&
        (only === null || sessions.some(s => s.id === q.sessionId)),
    );
    if (
      asks ||
      sessions.some(s => s.status === 'waiting') ||
      held.some(h => h.why === 'waits')
    ) {
      return 'waiting';
    }
    const works = sessions.some(s =>
      only === null ? isBusy(s) : this.sessionService.causes(s.id).some(isWork),
    );
    if (works) return 'working';
    return held.length > 0 ? 'paused' : 'idle';
  }

  /** Why a move is blocked, with its blanks filled. */
  private async reasonFor(run: Run, node: WorkflowNodeRecord): Promise<string> {
    const {reason} = node.config;
    if (typeof reason !== 'string' || reason.trim() === '') {
      return 'The workflow blocks it.';
    }
    const items = await this.workItemRepository.listWorkItemsByTask(
      run.task.id,
    );
    const left = items
      .filter(item => item.status !== 'done')
      .map(item => `W${item.number} ${item.title}`);
    return this.fill(run, reason.trim(), {
      left:
        items.length === 0
          ? 'its work items (it has none yet)'
          : left.length > 0
            ? left.join(', ')
            : 'nothing',
    });
  }

  /**
   * Whether an agent is doing the task's work now, or is to once it is
   * through with what it is on, not only answering.
   */
  private async atWork(taskId: string): Promise<boolean> {
    if ((await this.workItemTurns.on(taskId)) !== null) return true;
    return (await this.agentSessions(taskId)).some(({id}) =>
      this.sessionService.causes(id).some(isWork),
    );
  }

  /**
   * Stops the task's agents, and the work item that is on. With `onlyWork`,
   * what they were asked in comments goes on.
   */
  private async stopWork(
    taskId: string,
    {onlyWork = false}: {onlyWork?: boolean} = {},
  ): Promise<void> {
    const busy = (await this.agentSessions(taskId)).filter(isBusy);
    await Promise.all(
      busy.map(async ({id, status}) => {
        const cause = this.sessionService.currentCause(id);
        const running =
          !onlyWork ||
          this.sessionService.currentItem(id) !== null ||
          (cause !== null && isWork(cause));
        if (running) {
          this.agentMoves.delete(id);
          if (status !== 'idle') this.halted.add(id);
        }
        // Heard before it stops: a comment queued behind it goes next.
        const over = running ? this.sessionService.afterTurn(id) : null;
        await (onlyWork
          ? this.sessionService.stop(id, {running, queued: isWork})
          : this.sessionService.stop(id));
        await over;
      }),
    );
    await this.workItemTurns.stop(taskId);
    await this.change(taskId, {heldSends: []});
  }

  /**
   * Keeps what an agent was told, to tell it again. Resolves with false,
   * keeping nothing, if that was the person's own message to it.
   */
  private async hold(
    taskId: string,
    session: SessionRecord,
    {text, images, source, cause}: SentPrompt,
    why: HeldReason,
    {
      event = cause?.event,
      message,
    }: {event?: string | null; message?: string} = {},
  ): Promise<boolean> {
    if (session.agentId === null || (!source && !cause)) return false;
    return this.keep(taskId, {
      nodeId: source?.nodeId ?? null,
      agentId: session.agentId,
      text,
      ...(images.length > 0 && {images}),
      ...(typeof event === 'string' && {event}),
      why,
      ...(message !== undefined && {message}),
    });
  }

  /**
   * Holds something back for its agent, in place of what was before. A
   * comment it was only answering is added to the work it is to go on with.
   */
  private async keep(
    taskId: string,
    held: Omit<HeldSend, 'at'>,
  ): Promise<true> {
    const {heldSends} = await this.task(taskId);
    const before = heldSends.find(h => h.agentId === held.agentId);
    const adds =
      before !== undefined && isWork(before) && !isWork(held) ? before : null;
    await this.change(taskId, {
      heldSends: [
        ...heldSends.filter(h => h !== before),
        {
          ...held,
          ...(adds !== null && {
            nodeId: adds.nodeId,
            text: `${adds.text}\n\n${held.text}`,
            event: adds.event,
          }),
          at: new Date().toISOString(),
        },
      ],
    });
    return true;
  }

  /** Lets go of what is held back for an agent. `null` if nothing is. */
  private async release(
    taskId: string,
    agentId: string,
  ): Promise<HeldSend | null> {
    const {heldSends} = await this.task(taskId);
    const held = heldSends.find(h => h.agentId === agentId);
    if (held === undefined) return null;
    await this.change(taskId, {heldSends: heldSends.filter(h => h !== held)});
    return held;
  }

  private async send(run: Run, node: WorkflowNodeRecord): Promise<void> {
    const {text, agentId} = node.config;
    if (typeof text !== 'string' || text.trim() === '') return;
    const agent = run.board.agents.find(a => a.id === agentId);
    if (agent) await this.sendText(run, node, agent, text);
  }

  /** Fills what an agent is told and sends it, unless it went round too often. */
  private async sendText(
    run: Run,
    node: WorkflowNodeRecord | null,
    agent: WorkflowAgentRecord,
    template: string,
  ): Promise<void> {
    run.told.add(agent.id);
    const text = await this.fill(run, template);
    const task = await this.taskRepository.getTask(run.task.id);
    if (task === null) return;
    const images = run.input.images ?? [];
    if (
      node &&
      !(await this.count(task.id, node, agent, {
        text,
        ...(images.length > 0 && {images}),
        event: run.type,
      }))
    ) {
      return;
    }
    await this.tell(task, agent, text, node?.id ?? null, run.type, images);
  }

  /**
   * Sends a named agent something about the task, without waiting. A comment
   * interrupts what the agent is on, which its turn then goes on with; from
   * the workflow, it waits its turn, and takes the place of what is held back.
   */
  private async tell(
    task: TaskRecord,
    agent: WorkflowAgentRecord,
    text: string,
    nodeId: string | null,
    event: string | null,
    images: PromptImage[] = [],
  ): Promise<void> {
    await this.change(task.id, {lastAgentId: agent.id});
    const comment = event === 'comment_added';
    if (!comment) await this.release(task.id, agent.id);
    const how = comment
      ? await this.interrupting(task.id, agent.id)
      : {event, options: {}};
    await this.agentSessionService.send(task, agent, text, {
      source: {from: 'Workflow', ...(nodeId !== null && {nodeId})},
      ...how.options,
      cause: {event: how.event, byPerson: comment},
      ...(images.length > 0 && {images}),
    });
    this.boardEvents.changed(task.id);
  }

  /** How a comment goes to an agent: over what it is on, and going on with it. */
  private async interrupting(
    taskId: string,
    agentId: string,
  ): Promise<{event: string; options: SendOptions}> {
    const session = await this.sessionOf(taskId, agentId);
    const {heldSends} = await this.task(taskId);
    const paused =
      heldSends.some(h => h.agentId === agentId && h.why !== 'waits') ||
      (session !== null && this.pauses.has(session.id));
    const cause =
      session === null ? null : this.sessionService.currentCause(session.id);
    if (session !== null && cause !== null) this.interrupted.add(session.id);
    const works = cause !== null && isWork(cause);
    const item =
      session === null ? null : this.sessionService.currentItem(session.id);
    return {
      event: works ? (cause.event as string) : 'comment_added',
      options: {
        whenBusy: 'interrupt',
        ...(item !== null && {workItemId: item}),
        note: paused ? PAUSED_NOTE : works ? CUT_NOTE : COMMENT_NOTE,
      },
    };
  }

  /**
   * Counts one more time round for the node. At the limit it is held back
   * instead, for the person to say; then it resolves with false.
   */
  private async count(
    taskId: string,
    node: WorkflowNodeRecord,
    agent: WorkflowAgentRecord,
    what: {text: string; images?: PromptImage[]; event?: string},
  ): Promise<boolean> {
    const task = await this.task(taskId);
    const count = task.sendCounts[node.id] ?? 0;
    if (count < LOOP_LIMIT) {
      await this.change(taskId, {
        sendCounts: {...task.sendCounts, [node.id]: count + 1},
      });
      return true;
    }
    await this.keep(taskId, {
      nodeId: node.id,
      agentId: agent.id,
      ...what,
      why: 'loop',
      message: `went round ${count} times on its own`,
    });
    await this.log(taskId, 'loop_stopped', {agent: agent.name, rounds: count});
    return false;
  }

  /** The text with its blanks filled: the task's, the event's, and `values`. */
  private async fill(
    {board, task, input}: Run,
    template: string,
    values: Record<string, string> = {},
  ): Promise<string> {
    const project = await this.projectRepository.getProject(task.projectId);
    if (project === null) return template;
    const nameOf = (id: string | null | undefined) =>
      board.columns.find(c => c.id === id)?.name ?? '';
    return fillTemplate(template, {
      ...taskValues(project, task),
      from: nameOf(input.from),
      to: nameOf(input.to),
      by: input.by ?? '',
      ...input.values,
      ...values,
    });
  }

  private async moveAction(run: Run, node: WorkflowNodeRecord): Promise<void> {
    const {columnId: to, target, number, fromColumnId} = node.config;
    if (typeof to !== 'string') return;
    if (target !== 'number' && target !== 'next') {
      await this.move(run.task.id, to, 'workflow', run.depth);
      return;
    }
    let other: TaskRecord | null | undefined;
    if (target === 'number') {
      if (typeof number !== 'number') return;
      other = await this.taskRepository.getTaskByNumber(
        run.task.projectId,
        number,
      );
    } else {
      const from =
        typeof fromColumnId === 'string'
          ? fromColumnId
          : run.board.columns.find(c => c.category === 'unstarted')?.id;
      if (from === undefined) return;
      other = (await this.taskRepository.listTasksByColumn(from))
        .filter(
          t =>
            // Every project on the workflow has its own board.
            t.projectId === run.task.projectId &&
            t.id !== run.task.id &&
            closedReason(t) === null,
        )
        .sort((a, b) => a.number - b.number)
        .at(0);
    }
    if (!other) return;
    const {id} = other;
    if (id === run.task.id) {
      await this.move(id, to, 'workflow', run.depth);
      return;
    }
    // Another task's chains run in its own turn, not inside this one's: two
    // tasks moving each other would wait on each other for ever.
    this.handle(() =>
      this.locks.run(graphLock(id), () =>
        this.move(id, to, 'workflow', run.depth + 1),
      ),
    );
  }

  /**
   * Approves the task if it's in a done column, its agents are through, and
   * nothing would be lost. What would be is logged, for the person to say.
   */
  private async approveIfDone(taskId: string): Promise<void> {
    const task = await this.taskRepository.getTask(taskId);
    if (task === null || !(await this.isDone(task))) return;
    if (task.heldSends.length > 0) return;
    if ((await this.agentSessions(taskId)).some(isBusy)) return;
    if (await this.asked(taskId)) return;
    const leftovers = await this.worktreeService.leftovers(taskId);
    if (leftovers.uncommitted.length === 0 && leftovers.commitsOnNoBranch < 1) {
      await this.approve(taskId);
      return;
    }
    await this.log(taskId, 'would_lose', {
      ...leftovers,
      message: lossText(leftovers),
    });
  }

  private async approve(taskId: string): Promise<void> {
    await this.stopWork(taskId);
    await this.taskService.approveTask(taskId);
    await this.log(taskId, 'approved', {});
  }

  /** It's in a done column, and neither approved nor cancelled. */
  private async isDone(task: TaskRecord): Promise<boolean> {
    if (closedReason(task) !== null) return false;
    const columns = await this.workflowService.columnsOf(task.projectId);
    return columns.find(c => c.id === task.columnId)?.category === 'done';
  }

  /** The agent's session for the task as it is now. `null` if it has none. */
  private async sessionOf(taskId: string, agentId: string) {
    const sessions = await this.agentSessions(taskId);
    return (
      sessions.find(s => s.agentId === agentId && s.clearedAt === null) ?? null
    );
  }

  private async agentSessions(taskId: string) {
    const sessions = await this.sessionService.listTaskSessions(taskId);
    return sessions.filter(s => s.agentId !== null);
  }

  /** Whether one of the task's questions, or one like this, waits for an answer. */
  private async asked(
    taskId: string,
    like: (question: {
      sessionId: string | null;
      workItemId: string | null;
      createdAt: Date;
    }) => boolean = () => true,
  ): Promise<boolean> {
    const all = await this.questionRepository.listQuestionsByTask(taskId);
    return all.some(q => q.answeredAt === null && like(q));
  }

  private async task(id: string): Promise<TaskRecord> {
    const task = await this.taskRepository.getTask(id);
    if (task === null) throw new TaskNotFoundError(id);
    return task;
  }

  private async change(taskId: string, changes: TaskChanges): Promise<void> {
    await this.taskRepository.updateTask(taskId, changes);
    this.boardEvents.changed(taskId);
  }

  /** Logs what happened in the task's story. */
  private async log(
    taskId: string,
    type: string,
    data: Record<string, unknown>,
    workItemId: string | null = null,
  ): Promise<void> {
    const story = await this.sessionService.storyOf(await this.task(taskId));
    await this.sessionService.log(story.id, type, data, workItemId);
    this.boardEvents.changed(taskId);
  }
}

/** A task's chains run one after another. */
export const graphLock = (taskId: string) => `graph:${taskId}`;

/** Why nothing can be done with the task anymore; `null` if it can. */
export function closedReason(
  task: Pick<TaskRecord, 'approvedAt' | 'cancelledAt'>,
): string | null {
  if (task.approvedAt !== null) {
    return "It's approved, and its folder is gone.";
  }
  if (task.cancelledAt !== null) return "It's cancelled. Restore it first.";
  return null;
}

function newRun(
  board: Workflow,
  task: TaskRecord,
  type: EventType,
  input: EventInput,
  checking: boolean,
  depth: number,
): Run {
  return {
    board,
    task,
    type,
    input,
    checking,
    depth,
    done: new Set(),
    refusal: null,
    path: [],
    told: new Set(),
  };
}

/** The board's event nodes of a type, in the order they were made. */
function eventNodes(board: Workflow, type: EventType): WorkflowNodeRecord[] {
  return board.nodes.filter(n => n.type === type && n.kind === 'event');
}

/** The names or ids in a setting that takes several. */
function list(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((v): v is string => typeof v === 'string')
    : [];
}

/** On a turn, waiting in one, or with something queued. */
function isBusy(session: {status: string; queued: unknown[]}): boolean {
  return session.status !== 'idle' || session.queued.length > 0;
}

/** It has an agent do the task's work, not only answer the person. */
function isWork({event}: {event?: string | null}): boolean {
  return typeof event === 'string' && event !== 'comment_added';
}

/** What an agent goes on with, as work: what it was at, or its column's. */
function workEvent(event: string | null | undefined): string {
  return event && event !== 'comment_added' ? event : 'task_moved';
}

/** Why a turn ended without being done. */
function reasonOf({failure, stopReason}: TurnEnd): string {
  if (failure) return failure.message;
  if (stopReason === 'max_tokens') return 'it ran out of room to answer';
  if (stopReason === 'refusal') return 'it refused';
  return `its turn ended with "${stopReason ?? 'an error'}"`;
}

/** What would be lost with the task's folder, in a sentence. */
function lossText({uncommitted, commitsOnNoBranch}: Leftovers): string {
  const parts = [
    ...(uncommitted.length > 0
      ? [
          `${uncommitted.length} changed file${uncommitted.length === 1 ? '' : 's'} not handed over`,
        ]
      : []),
    ...(commitsOnNoBranch > 0
      ? [
          `${commitsOnNoBranch} commit${commitsOnNoBranch === 1 ? '' : 's'} on no branch`,
        ]
      : []),
  ];
  return `Its folder still has ${parts.join(' and ')}.`;
}

/** The text an event's data holds, or `''`. */
function textIn(data: unknown): string {
  const text = (data as {text?: unknown} | null | undefined)?.text;
  return typeof text === 'string' ? text : '';
}
