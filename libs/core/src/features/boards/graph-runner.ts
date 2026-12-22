import type {PromptImage} from '@tukod/infra-agent';
import type {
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
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import type {TurnEnd} from '../sessions/live-session';
import type {SessionService} from '../sessions/session.service';
import {TaskNotFoundError} from '../tasks/task.errors';
import type {TaskService} from '../tasks/task.service';
import type {Leftovers, WorktreeService} from '../tasks/worktree.service';
import {
  CONTEXT_BLANKS,
  isNodeType,
  type EventType,
} from '../workflows/node-types';
import type {Workflow, WorkflowService} from '../workflows/workflow.service';
import type {AgentSessionService} from './agent-session.service';
import type {BoardEvents} from './board-events';
import {fillTemplate, itemValues} from './fill-ins';
import {globOf} from './glob';
import type {Locks} from './locks';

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
  /** The named agents a comment is for, when it names some. */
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

/** What an agent told of a comment hears, while no work is being done. */
const REPLY_ONLY =
  "None of the task's work items is being done now, so only answer: don't change any files. If the person asks for a change to the work, record it with request_changes, then move the task with move_task to the column where its work items are done.";

/** What an agent named in a comment is sent, when the workflow doesn't send it one. */
const MENTION =
  '{rules}\n\n{task}\n\nThe person commented on {task.key}, to you: {comment}';

/** What a check is for: a refusal, or what a chain would come to. */
type Checking = 'refusals' | 'actions';

/** A run of the graph for one event. */
interface Run {
  board: Workflow;
  task: TaskRecord;
  type: EventType;
  input: EventInput;
  /** Nodes already run for this event: two wires into one node run it once. */
  done: Set<string>;
  /** Only checking: nothing that changes anything. */
  checking: Checking | null;
  refusal: string | null;
  depth: number;
  /** The nodes the task went through, in order: for following it. */
  path: string[];
  /** The actions a check came to, in order. */
  actions: WorkflowNodeRecord[];
  /** The agents it sent something to. */
  told: Set<string>;
}

/** A work item being done now, as this run of the app started it. */
interface Attempt {
  itemId: string;
  /** What was asked to change in it, as its agent was told. */
  request: string | null;
}

/**
 * Runs a project's workflow for its tasks: when something happens to a task,
 * each event node for it starts a chain, and the task travels along the
 * wires through conditions (true or false) and actions. Do work items has an
 * agent do its unfinished work items one after another, then goes on. Agents
 * are only ever told things: the workflow moves tasks, the person can always
 * drag them, and an agent's own move is made once its turn ends. A Send or a
 * Do work items that goes round more than five times for a task without the
 * person stepping in is held back until they say to keep going. A task in a
 * done column is approved once its agents are through and nothing would be
 * lost.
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
  private readonly boardEvents: BoardEvents;
  private readonly locks: Locks;
  /** Ended turns, and moves of other tasks, still being handled. */
  private readonly handling = new Set<Promise<void>>();
  /** The work item each task's agent is doing, by task. */
  private readonly attempts = new Map<string, Attempt>();
  /** Moves agents asked for, by session, until its turn ends. */
  private readonly agentMoves = new Map<string, AgentMove>();
  /** Sessions whose turn was stopped here, whose end then means nothing. */
  private readonly halted = new Set<string>();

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
    this.boardEvents = boardEvents;
    this.locks = locks;
  }

  /**
   * Starts listening to agents' turns: a named agent's turn that ends
   * finishes its work item, or sets off its events. Returns a function that
   * stops listening.
   */
  listen(): () => void {
    return this.sessionService.onTurnEnd((session, workItemId, end) => {
      const {taskId, agentId} = session;
      if (taskId === null || agentId === null) return;
      this.handle(() =>
        this.locks.run(graphLock(taskId), () =>
          this.turnEnded(taskId, agentId, session, workItemId, end),
        ),
      );
    });
  }

  /**
   * Picks up after tukod was closed: a work item whose agent was working is
   * stopped, for the person to try again, unless it waits on an answer. A
   * task in a done column is approved if nothing would be lost.
   */
  async recover(): Promise<void> {
    for (const project of await this.projectRepository.listProjects()) {
      const columns = await this.workflowService.columnsOf(project.id);
      const done = new Set(
        columns.filter(c => c.category === 'done').map(c => c.id),
      );
      const tasks = await this.taskRepository.listTasksByProject(project.id);
      for (const {id, columnId, runningNodeId, approvedAt} of tasks) {
        const finished = columnId !== null && done.has(columnId);
        if (approvedAt !== null || (runningNodeId === null && !finished)) {
          continue;
        }
        await this.locks.run(graphLock(id), async () => {
          const item = await this.activeItem(id);
          if (item && !(await this.asked(id, q => q.workItemId === item.id))) {
            await this.stopItem(item);
            await this.log(id, 'turn_stuck', {
              message: `tukod was closed while W${item.number} was being done.`,
            });
          }
          await this.approveIfDone(id);
        });
      }
    }
  }

  /**
   * Resolves once every agent turn that has ended has been handled: its work
   * item finished and the chains it set off run. A Send in them doesn't wait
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
   * Moves the task to the column, unless a Before task moved chain refuses,
   * or it would start work it isn't ready for. Work going on is stopped
   * first, keeping its changes. Then every On task moved chain runs. A move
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
    const input = {from: task.columnId, to: toColumnId, by};
    const before = await this.check(
      board,
      task,
      'before_task_moved',
      input,
      'refusals',
    );
    if (before.refusal !== null) return before.refusal;
    const node = await this.workNode(board, task, toColumnId, by);
    return node ? this.notReady(task.id) : null;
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
   * The named agents a comment on the task would go to where it is now, by
   * trying the On comment added chains. None once it's approved or
   * cancelled.
   */
  async commentReaders(task: TaskRecord): Promise<WorkflowAgentRecord[]> {
    const board = await this.workflowService.boardOf(task.projectId);
    if (board === null || closedReason(task) !== null) return [];
    const {actions} = await this.check(
      board,
      task,
      'comment_added',
      {},
      'actions',
    );
    const ids = new Set(
      actions
        .filter(node => node.type === 'send' && saysSomething(node))
        .map(node => sendTo(board, task, node)),
    );
    return board.agents.filter(agent => ids.has(agent.id));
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
   * Has the task's unfinished work items done, for the person: where it is,
   * if work is done there, or else by moving it to the first column where it
   * is. Work already going on is left to come to them.
   */
  startWork(taskId: string): Promise<MoveOutcome> {
    return this.locks.run(graphLock(taskId), async () => {
      const task = await this.task(taskId);
      const {columnId} = task;
      if (await this.activeItem(taskId)) {
        return {moved: false, columnId, refusal: null};
      }
      const board = await this.workflowService.boardOf(task.projectId);
      const columns = board?.columns ?? [];
      for (const column of [
        ...columns.filter(c => c.id === columnId),
        ...columns.filter(c => c.id !== columnId),
      ]) {
        const node = await this.workNode(
          board as Workflow,
          task,
          column.id,
          'person',
        );
        if (!node) continue;
        if (column.id !== columnId) {
          return this.move(taskId, column.id, 'person', 0);
        }
        const refusal =
          closedReason(task) ?? (await this.workFrom(task, node, 0));
        return {moved: false, columnId, refusal};
      }
      return {
        moved: false,
        columnId,
        refusal: 'No column of the workflow has work items done.',
      };
    });
  }

  /**
   * Goes on with what stopped: sends what a stopped loop or a stuck agent
   * left, or has the work item that stopped done again. Resolves with why it
   * can't, or `null`.
   */
  keepGoing(taskId: string): Promise<string | null> {
    return this.locks.run(graphLock(taskId), async () => {
      const task = await this.task(taskId);
      const closed = closedReason(task);
      if (closed !== null) return closed;
      const board = await this.workflowService.boardOf(task.projectId);
      const {heldSend: held, runningNodeId} = task;
      if (board === null || (held === null && runningNodeId === null)) {
        return null;
      }
      if (held === null && (await this.activeItem(taskId))) return null;
      const nodeId = held?.nodeId ?? (runningNodeId as string);
      const node = board.nodes.find(n => n.id === nodeId);
      // Held back at a Do work items, there is nothing said to send.
      const work = held !== null && held.text === '' && !held.images?.length;
      if (!held || node?.type === 'do_work_items' || (!node && work)) {
        if (node) {
          // While it can't start, it stays stopped.
          const refusal = await this.notReady(taskId);
          if (refusal !== null) return refusal;
          await this.change(taskId, {heldSend: null, sendCounts: {}});
          return this.workFrom(task, node, 0);
        }
        await this.change(taskId, {
          heldSend: null,
          runningNodeId: null,
          sendCounts: {},
        });
        return 'The workflow no longer has the step it stopped at. Move the task instead.';
      }
      const agent = board.agents.find(a => a.id === held.agentId);
      if (!agent) {
        return 'The workflow no longer has the agent it was for. Move the task instead.';
      }
      await this.change(taskId, {
        heldSend: null,
        sendCounts: {[held.nodeId]: 1},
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
    });
  }

  /** Lets go of what stopped: the task stays where it is. */
  stopHere(taskId: string): Promise<void> {
    return this.locks.run(graphLock(taskId), async () => {
      const task = await this.task(taskId);
      if (await this.activeItem(taskId)) return;
      if (task.heldSend === null && task.runningNodeId === null) return;
      await this.change(taskId, {
        heldSend: null,
        runningNodeId: null,
        sendCounts: {},
      });
      await this.log(taskId, 'stopped_here', {});
    });
  }

  /**
   * Stops everything going on for the task: its agents' turns, and the work
   * item being done, which keeps its changes and goes back to do.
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

  /** Approves the task if nothing holds it back any more, like its last question. */
  approveIfReady(taskId: string): Promise<void> {
    return this.locks.run(graphLock(taskId), () => this.approveIfDone(taskId));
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

  /** A named agent's turn ended. */
  private async turnEnded(
    taskId: string,
    agentId: string,
    session: SessionRecord,
    workItemId: string | null,
    end: TurnEnd,
  ): Promise<void> {
    // Stopped by a move, or by the task going: whoever stopped it saw to it.
    if (this.halted.delete(session.id)) return;
    const task = await this.taskRepository.getTask(taskId);
    if (task === null) return;
    const board = await this.workflowService.boardOf(task.projectId);
    const agent = board?.agents.find(a => a.id === agentId)?.name ?? 'An agent';
    const active = await this.activeItem(taskId);
    const item = active?.id === workItemId ? active : null;
    this.boardEvents.changed(taskId);

    if (end.stopReason !== 'end_turn') {
      this.agentMoves.delete(session.id);
      const stopped = end.stopReason === 'cancelled';
      const reason = reasonOf(end);
      if (item) await this.stopItem(item);
      else if (workItemId === null) await this.hold(task, agentId, session);
      // The person's own message to it failing is theirs to see and resend;
      // a work item that stopped before its turn ended has said so.
      if (item || (workItemId === null && end.cause.event !== null)) {
        await this.log(taskId, stopped ? 'work_stopped' : 'turn_stuck', {
          agent,
          message: stopped ? `${agent} was stopped.` : reason,
        });
      }
      if (!stopped) {
        await this.runEvent(
          taskId,
          'session_stuck',
          {agentId, values: {reason, agent}},
          0,
        );
      }
      return;
    }

    // Waiting on the person isn't finished. A question it asked in answer to
    // a comment doesn't hold up the work item it does.
    const waits = await this.asked(
      taskId,
      q => q.sessionId === session.id && q.workItemId === workItemId,
    );
    if (waits) return;
    if (item) await this.finishItem(item);
    const move = this.agentMoves.get(session.id);
    this.agentMoves.delete(session.id);
    if (move && move.taskId === taskId) {
      await this.move(taskId, move.toColumnId, 'agent', 0, agent);
    }
    if (item) {
      // Where the agent moved it, its work isn't gone on with; or it was
      // started afresh there.
      const now = await this.taskRepository.getTask(taskId);
      const node = board?.nodes.find(n => n.id === now?.runningNodeId);
      const started = (await this.activeItem(taskId)) !== null;
      if (now && now.runningNodeId !== null && !started) {
        if (node) await this.nextItem(now, node, 0);
        else await this.lostStep(taskId);
      }
    } else if (ownWork(end)) {
      const reply = await this.sessionService.latestEvent(session.id, [
        'message',
      ]);
      await this.runEvent(
        taskId,
        'session_finished',
        {agentId, values: {reply: textIn(reply?.data), agent}},
        0,
      );
    }
    await this.approveIfDone(taskId);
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
    const run = newRun(board, task, type, input, null, depth);
    await this.follow(run, eventNodes(board, type));
    // Whoever the comment names hears it, even where the workflow has no say.
    for (const id of input.mentions ?? []) {
      const agent = board.agents.find(a => a.id === id);
      if (agent && !run.told.has(id)) {
        await this.sendText(run, null, agent, MENTION);
      }
    }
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

  /** Tries an event's chains without changing anything. */
  private async check(
    board: Workflow,
    task: TaskRecord,
    type: EventType,
    input: EventInput,
    checking: Checking,
  ): Promise<Run> {
    const run = newRun(board, task, type, input, checking, 0);
    for (const node of eventNodes(board, type)) {
      await this.walk(run, node);
      if (run.refusal !== null) break;
    }
    return run;
  }

  /** The Do work items that moving the task to the column would come to. */
  private async workNode(
    board: Workflow,
    task: TaskRecord,
    toColumnId: string,
    by: Mover,
  ): Promise<WorkflowNodeRecord | null> {
    const {actions} = await this.check(
      board,
      {...task, columnId: toColumnId},
      'task_moved',
      {from: task.columnId, to: toColumnId, by},
      'actions',
    );
    return actions.find(node => node.type === 'do_work_items') ?? null;
  }

  /** Why the task's work can't start. `null` if it can. */
  private async notReady(taskId: string): Promise<string | null> {
    const items = await this.workItemRepository.listWorkItemsByTask(taskId);
    if (items.length === 0) return 'It has no work items yet. Add one first.';
    const open = (
      await this.questionRepository.listQuestionsByTask(taskId)
    ).filter(q => q.answeredAt === null);
    if (open.length > 0) {
      const names = open.map(q => `Q${q.number}`);
      const last = names.pop();
      return names.length === 0
        ? `${last} isn't answered yet.`
        : `${names.join(', ')} and ${last} aren't answered yet.`;
    }
    return items.every(item => item.status === 'done')
      ? 'Nothing is left to do: all its work items are done. Add one, or ask for changes to one, first.'
      : null;
  }

  /**
   * A refusal as the task's story keeps it. One because its work can't start
   * yet is marked: it stands only until there is work to do.
   */
  private async reason(
    taskId: string,
    message: string,
  ): Promise<{message: string; unready?: true}> {
    const unready = message === (await this.notReady(taskId));
    return {message, ...(unready && {unready})};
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
      await this.log(taskId, 'move_refused', {
        ...how,
        ...(await this.reason(taskId, refusal)),
      });
      return {moved: false, columnId: task.columnId, refusal};
    }
    if (task.runningNodeId !== null || to.category === 'unstarted') {
      await this.stopWork(taskId);
    }
    await this.change(taskId, {
      columnId: to.id,
      ...(by !== 'workflow' && {heldSend: null}),
    });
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
  ): Promise<'out' | 'true' | 'false' | null> {
    if (!isNodeType(node.type)) return null;
    const config = node.config;
    if (node.kind === 'action' && run.checking === 'refusals') {
      if (node.type === 'refuse') {
        const reason = typeof config.reason === 'string' ? config.reason : '';
        run.refusal = reason.trim() || 'The workflow refused it.';
      }
      return null;
    }
    if (node.kind === 'action' && run.checking === 'actions') {
      run.actions.push(node);
      return node.type === 'do_work_items' ? null : 'out';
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

      // Conditions.
      case 'column_is':
      case 'moved_by':
      case 'agent_is':
      case 'task_is':
      case 'work_items_done':
      case 'test_cases_pass':
      case 'has_tag':
      case 'touches_files':
      case 'column_has_room':
        return (await this.condition(run, node)) ? 'true' : 'false';

      // Actions.
      case 'refuse':
        return null;
      case 'do_work_items': {
        const refusal = await this.workFrom(run.task, node, run.depth);
        if (refusal !== null) {
          await this.log(
            run.task.id,
            'work_refused',
            await this.reason(run.task.id, refusal),
          );
        }
        // What comes after it runs once the work items are done.
        return null;
      }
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
    const {from, to, by, agentId} = run.input;
    const items = () =>
      this.workItemRepository.listWorkItemsByTask(run.task.id);
    switch (node.type) {
      case 'column_is': {
        // Where it is now: a Move earlier in the chain may have moved it.
        const now = async () =>
          run.checking === null
            ? (await this.taskRepository.getTask(task.id))?.columnId
            : task.columnId;
        const at =
          config.which === 'from'
            ? from
            : config.which === 'to'
              ? to
              : await now();
        return at !== undefined && at !== null && at === config.columnId;
      }
      case 'moved_by':
        return by !== undefined && by === config.by;
      case 'agent_is':
        return (
          agentId !== undefined &&
          agentId !== null &&
          agentId === config.agentId
        );
      case 'task_is':
        return (await this.stateOf(task.id)) === config.state;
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
        if (typeof config.tag !== 'string') return false;
        const wanted = config.tag.trim().toLowerCase();
        const tagIds = new Set((await items()).flatMap(item => item.tagIds));
        for (const tagId of tagIds) {
          const tag = await this.tagRepository.getTag(tagId);
          if (tag?.name.toLowerCase() === wanted) return true;
        }
        return false;
      }
      case 'touches_files': {
        if (typeof config.pattern !== 'string') return false;
        const matches = globOf(config.pattern);
        const files = await this.worktreeService
          .changedFiles(task.id)
          .catch(() => []);
        return files.some(file => matches(file));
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

  /** What a task's agents are doing now. */
  private async stateOf(
    taskId: string,
  ): Promise<'working' | 'idle' | 'waiting' | 'stuck'> {
    const sessions = await this.agentSessions(taskId);
    if (sessions.some(s => s.status === 'waiting')) return 'waiting';
    if (await this.asked(taskId, q => q.sessionId !== null)) return 'waiting';
    if (sessions.some(isBusy)) return 'working';
    const task = await this.taskRepository.getTask(taskId);
    const stopped =
      task !== null &&
      (task.heldSend !== null || task.runningNodeId !== null) &&
      !(await this.activeItem(taskId));
    return stopped ? 'stuck' : 'idle';
  }

  /**
   * Has the task's unfinished work items done, one after another, from a Do
   * work items. Resolves with why it can't, or `null`.
   */
  private async workFrom(
    task: TaskRecord,
    node: WorkflowNodeRecord,
    depth: number,
  ): Promise<string | null> {
    if (await this.activeItem(task.id)) return null;
    const refusal = await this.notReady(task.id);
    if (refusal !== null) return refusal;
    const agent = await this.agentOf(task, node);
    if (agent === null) return 'Do work items has no agent.';
    if (!(await this.count(task.id, node, agent, {text: ''}))) return null;
    await this.change(task.id, {runningNodeId: node.id});
    await this.nextItem(task, node, depth);
    return null;
  }

  /** Has the next unfinished work item done; or, with none left, goes on. */
  private async nextItem(
    task: TaskRecord,
    node: WorkflowNodeRecord,
    depth: number,
  ): Promise<void> {
    const items = await this.workItemRepository.listWorkItemsByTask(task.id);
    const item = items.find(i => i.status !== 'done');
    if (item) return this.startItem(task, node, item);
    await this.change(task.id, {runningNodeId: null});
    const now = await this.taskRepository.getTask(task.id);
    const board = await this.workflowService.boardOf(task.projectId);
    if (now === null || board === null) return;
    const run = newRun(board, now, 'task_moved', {}, null, depth);
    // The way it goes on starts where it stopped.
    run.done.add(node.id);
    run.path.push(node.id);
    await this.follow(run, after(board, node, 'out'));
  }

  /** Tells the node's agent to do the work item. */
  private async startItem(
    task: TaskRecord,
    node: WorkflowNodeRecord,
    item: WorkItemRecord,
  ): Promise<void> {
    const agent = await this.agentOf(task, node);
    if (agent === null) return this.lostStep(task.id);
    try {
      await this.worktreeService.itemStarted(item);
      await this.workItemRepository.updateWorkItem(item.id, {status: 'active'});
      const active: WorkItemRecord = {...item, status: 'active'};
      const attempt: Attempt = {itemId: item.id, request: item.request};
      this.attempts.set(task.id, attempt);
      await this.log(
        task.id,
        'item_started',
        {number: item.number, title: item.title, agent: agent.name},
        item.id,
      );
      const template =
        typeof node.config.text === 'string' ? node.config.text : '';
      const said = await this.fill(task, active, template, {});
      const {turn} = await this.agentSessionService.send(
        task,
        agent,
        // What was asked to change is in its block; without one, say it.
        item.request === null || template.includes('{item}')
          ? said
          : `${said}\n\nThe person asked for this change to it: ${item.request}`,
        {
          source: {from: 'Workflow', nodeId: node.id},
          workItemId: item.id,
          cause: {event: 'do_work_items', byPerson: false},
        },
      );
      // Dropped from the queue, it never had a turn to end.
      void turn.then(
        reason => {
          if (reason !== 'cancelled') return;
          this.handle(() =>
            this.locks.run(graphLock(task.id), () =>
              this.dropped(task.id, attempt, agent),
            ),
          );
        },
        () => {},
      );
    } catch (error) {
      await this.stopItem(item);
      await this.log(task.id, 'turn_stuck', {
        agent: agent.name,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /** What an agent was told to do was dropped before its turn began. */
  private async dropped(
    taskId: string,
    attempt: Attempt,
    agent: WorkflowAgentRecord,
  ): Promise<void> {
    if (this.attempts.get(taskId) !== attempt) return;
    const item = await this.activeItem(taskId);
    if (item?.id !== attempt.itemId) return;
    await this.stopItem(item);
    await this.log(taskId, 'work_stopped', {
      agent: agent.name,
      message: `${agent.name} was stopped.`,
    });
  }

  /** The work item is done, unless a change to it was asked for since. */
  private async finishItem(item: WorkItemRecord): Promise<void> {
    const attempt = this.attempts.get(item.taskId);
    this.attempts.delete(item.taskId);
    // Without its snapshot it is done all the same: only its diff misses it.
    await this.worktreeService.itemStopped(item).catch(() => {});
    const asked =
      attempt?.itemId === item.id && attempt.request !== item.request;
    await this.workItemRepository.updateWorkItem(
      item.id,
      asked ? {status: 'todo'} : {status: 'done', request: null},
    );
    if (!asked) {
      await this.log(
        item.taskId,
        'item_finished',
        {number: item.number, title: item.title},
        item.id,
      );
    }
  }

  /** The work item stops as it is, to be done later. Its changes stay. */
  private async stopItem(item: WorkItemRecord): Promise<void> {
    this.attempts.delete(item.taskId);
    await this.worktreeService.itemStopped(item).catch(() => {});
    await this.workItemRepository.updateWorkItem(item.id, {status: 'todo'});
    this.boardEvents.changed(item.taskId);
  }

  /** Stops the task's agents, and the work item being done. */
  private async stopWork(taskId: string): Promise<void> {
    const busy = (await this.agentSessions(taskId)).filter(isBusy);
    await Promise.all(
      busy.map(async ({id, status}) => {
        this.agentMoves.delete(id);
        if (status !== 'idle') this.halted.add(id);
        await this.sessionService.stop(id);
        await this.sessionService.afterTurn(id);
      }),
    );
    const item = await this.activeItem(taskId);
    if (item) await this.stopItem(item);
    await this.change(taskId, {runningNodeId: null, heldSend: null});
  }

  /** The step its work was at is gone from the workflow. */
  private async lostStep(taskId: string): Promise<void> {
    await this.change(taskId, {runningNodeId: null});
    await this.log(taskId, 'turn_stuck', {
      message:
        'The workflow changed while its work items were being done, and no longer has that step. Move the task to go on.',
    });
  }

  /** Keeps what a stuck or stopped agent was told by the workflow, to try again. */
  private async hold(
    task: TaskRecord,
    agentId: string,
    session: SessionRecord,
  ): Promise<void> {
    const prompt = await this.sessionService.latestEvent(session.id, [
      'prompt',
    ]);
    const {source, cause, images} = (prompt?.data ?? {}) as {
      source?: {nodeId?: unknown};
      cause?: {event?: unknown};
      images?: PromptImage[];
    };
    if (typeof source?.nodeId !== 'string') return;
    await this.change(task.id, {
      heldSend: {
        nodeId: source.nodeId,
        agentId,
        text: textIn(prompt?.data),
        ...(images && images.length > 0 && {images}),
        ...(typeof cause?.event === 'string' && {event: cause.event}),
        at: new Date().toISOString(),
      },
    });
  }

  private async send(run: Run, node: WorkflowNodeRecord): Promise<void> {
    const template = node.config.text;
    if (typeof template !== 'string' || !saysSomething(node)) return;
    // Where it is now: a Move earlier in the chain may have moved it.
    const now = await this.taskRepository.getTask(run.task.id);
    if (now === null) return;
    const ids =
      node.config.to === 'column' && run.input.mentions?.length
        ? run.input.mentions
        : [sendTo(run.board, now, node)];
    for (const id of new Set(ids)) {
      const agent = run.board.agents.find(a => a.id === id);
      if (agent) await this.sendText(run, node, agent, template);
    }
  }

  /** Fills what a Send says and sends it, unless it went round too often. */
  private async sendText(
    run: Run,
    node: WorkflowNodeRecord | null,
    agent: WorkflowAgentRecord,
    template: string,
  ): Promise<void> {
    run.told.add(agent.id);
    const columns = run.board.columns;
    const nameOf = (id: string | null | undefined) =>
      columns.find(c => c.id === id)?.name ?? '';
    const filled = await this.fill(run.task, null, template, {
      from: nameOf(run.input.from),
      to: nameOf(run.input.to),
      by: run.input.by ?? '',
      ...run.input.values,
    });
    const task = await this.taskRepository.getTask(run.task.id);
    if (task === null) return;
    const text =
      run.type === 'comment_added' && task.runningNodeId === null
        ? `${filled}\n\n${REPLY_ONLY}`
        : filled;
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
    await this.tell(task, agent, text, node?.id, run.type, images);
  }

  /** Sends a named agent something about the task, without waiting. */
  private async tell(
    task: TaskRecord,
    agent: WorkflowAgentRecord,
    text: string,
    nodeId: string | undefined,
    event: string | null,
    images: PromptImage[] = [],
  ): Promise<void> {
    await this.agentSessionService.send(task, agent, text, {
      source: {from: 'Workflow', ...(nodeId !== undefined && {nodeId})},
      cause: {event, byPerson: event === 'comment_added'},
      ...(images.length > 0 && {images}),
    });
    this.boardEvents.changed(task.id);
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
    await this.change(taskId, {
      heldSend: {
        nodeId: node.id,
        agentId: agent.id,
        ...what,
        at: new Date().toISOString(),
      },
    });
    await this.log(taskId, 'loop_stopped', {agent: agent.name, rounds: count});
    return false;
  }

  /** The text with its blanks filled: the task's, the work item's, and `values`. */
  private async fill(
    task: TaskRecord,
    item: WorkItemRecord | null,
    template: string,
    values: Record<string, string>,
  ): Promise<string> {
    const project = await this.projectRepository.getProject(task.projectId);
    if (project === null) return template;
    // The project, rules, task and item blocks, read now, only if it has them.
    const blocks = CONTEXT_BLANKS.some(name => template.includes(`{${name}}`))
      ? await this.agentSessionService.contextBlocks(task.id, item)
      : {};
    return fillTemplate(template, {
      ...itemValues(project, task, item),
      ...blocks,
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
    if (task.runningNodeId !== null || task.heldSend !== null) return;
    if ((await this.agentSessions(taskId)).some(isBusy)) return;
    if (await this.asked(taskId, () => true)) return;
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

  private async agentOf(
    task: TaskRecord,
    node: WorkflowNodeRecord,
  ): Promise<WorkflowAgentRecord | null> {
    const board = await this.workflowService.boardOf(task.projectId);
    return board?.agents.find(a => a.id === node.config.agentId) ?? null;
  }

  private async agentSessions(taskId: string) {
    const sessions = await this.sessionService.listTaskSessions(taskId);
    return sessions.filter(s => s.agentId !== null);
  }

  private async activeItem(taskId: string): Promise<WorkItemRecord | null> {
    const items = await this.workItemRepository.listWorkItemsByTask(taskId);
    return items.find(item => item.status === 'active') ?? null;
  }

  /** Whether one of the task's questions like this waits for an answer. */
  private async asked(
    taskId: string,
    like: (question: {
      sessionId: string | null;
      workItemId: string | null;
    }) => boolean,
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
  checking: Checking | null,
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
    actions: [],
    told: new Set(),
  };
}

/** The board's event nodes of a type, in the order they were made. */
function eventNodes(board: Workflow, type: EventType): WorkflowNodeRecord[] {
  return board.nodes.filter(n => n.type === type && n.kind === 'event');
}

/** The nodes wired to one of a node's ways out. */
function after(
  board: Workflow,
  node: WorkflowNodeRecord,
  port: 'out' | 'true' | 'false',
): WorkflowNodeRecord[] {
  return board.wires
    .filter(w => w.fromNodeId === node.id && w.fromPort === port)
    .flatMap(w => board.nodes.find(n => n.id === w.toNodeId) ?? []);
}

/** The named agent a Send is for: the one it picks, or its column's. */
function sendTo(
  board: Workflow,
  task: TaskRecord,
  node: WorkflowNodeRecord,
): string | null {
  if (node.config.to === 'column') {
    return board.columns.find(c => c.id === task.columnId)?.agentId ?? null;
  }
  return typeof node.config.agentId === 'string' ? node.config.agentId : null;
}

/** On a turn, waiting in one, or with something queued. */
function isBusy(session: {status: string; queued: unknown[]}): boolean {
  return session.status !== 'idle' || session.queued.length > 0;
}

/** The turn did what a Send told its agent, other than to answer a comment. */
function ownWork({cause: {event}}: TurnEnd): boolean {
  return (
    event !== null && event !== 'comment_added' && event !== 'do_work_items'
  );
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

/** Whether a Send has anything to say: a blank one sends nothing. */
function saysSomething(node: WorkflowNodeRecord): boolean {
  const {text} = node.config;
  return typeof text === 'string' && text.trim() !== '';
}

/** The text an event's data holds, or `''`. */
function textIn(data: unknown): string {
  const text = (data as {text?: unknown} | null | undefined)?.text;
  return typeof text === 'string' ? text : '';
}
