import type {PromptFile, PromptImage} from '@tukod/infra-agent';
import type {
  ColumnRecord,
  FactRepository,
  HeldReason,
  HeldSend,
  ProjectRepository,
  QuestionRepository,
  SessionEventRecord,
  TaskRepository,
  TestCaseRepository,
  WorkflowAgentRecord,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import type {CodingAgentService} from '../agents/coding-agent.service';
import {ProjectNotFoundError} from '../projects/project.errors';
import type {SessionService, SessionState} from '../sessions/session.service';
import {TaskNotFoundError} from '../tasks/task.errors';
import type {TaskService} from '../tasks/task.service';
import type {TaskState} from '../tasks/task-state';
import {WorkItemNotFoundError} from '../tasks/work-item.errors';
import type {WorkItemService} from '../tasks/work-item.service';
import type {Leftovers, WorktreeService} from '../tasks/worktree.service';
import type {TaskStateName} from '../workflows/node-types';
import type {Workflow, WorkflowService} from '../workflows/workflow.service';
import type {BoardEvents} from './board-events';
import {
  BlankCommentError,
  BlankRequestError,
  NotAnAgentSessionError,
  ProjectBusyError,
  TaskClosedError,
  UnknownColumnError,
} from './board.errors';
import {closedReason, type GraphRunner, type MoveOutcome} from './graph-runner';
import type {TurnedOff, WorkItemTurns} from './work-item-turns';

export interface BoardServiceDeps {
  projectRepository: ProjectRepository;
  taskRepository: TaskRepository;
  workItemRepository: WorkItemRepository;
  testCaseRepository: TestCaseRepository;
  questionRepository: QuestionRepository;
  factRepository: FactRepository;
  taskService: TaskService;
  workflowService: WorkflowService;
  sessionService: SessionService;
  codingAgentService: Pick<CodingAgentService, 'settingsFor'>;
  workItemService: Pick<WorkItemService, 'addWorkItem'>;
  worktreeService: Pick<WorktreeService, 'leftovers'>;
  graphRunner: GraphRunner;
  workItemTurns: WorkItemTurns;
  boardEvents: BoardEvents;
}

/** How many of a task's test cases are marked passed, of how many. */
export interface TestCount {
  passed: number;
  total: number;
}

/**
 * What about a task waits on the person: a question to answer, an agent
 * asking permission, a move that was refused, or an agent that stopped.
 */
export interface Attention {
  kind: 'question' | 'permission' | 'refused' | 'stopped';
  message: string;
  /** Since when. */
  at: Date;
}

/**
 * Why an agent isn't running: something is held back for it, it asked a
 * question or for permission, or it is through.
 */
export type StoppedWhy =
  | Exclude<HeldReason, 'waits'>
  | 'question'
  | 'permission'
  | 'finished';

/** One of a task's named agents, and what it is doing. */
export interface TaskAgent {
  id: string;
  name: string;
  /** The coding agent it runs on, like `claude-code`. */
  agent: string;
  /** Its session. `null` once the workflow ended its conversation. */
  sessionId: string | null;
  /** It runs, or is stopped. */
  running: boolean;
  /** Why it is stopped. `null` while it runs. */
  why: StoppedWhy | null;
  /** What failed, or what it said it waits for. */
  message: string | null;
  /** The number of the question it waits on. */
  question: number | null;
  /** Since when it runs, or is stopped. `null` if not known. */
  at: Date | null;
  /** It stopped before it was through, so it can go on: `continueAgent`. */
  canContinue: boolean;
}

/** A work item as its task's card counts it. */
export type BoardWorkItem = Pick<WorkItemRecord, 'number' | 'title' | 'status'>;

/** A task on the project's board, with everything its card says. */
export type BoardTask = TaskState & {
  /** In the order they are done. */
  workItems: BoardWorkItem[];
  tests: TestCount;
  /** Its named agents' sessions, oldest first. */
  sessions: SessionState[];
  /** What waits on the person. `null` for nothing. */
  attention: Attention | null;
  /** What it is doing: working, waiting on the person, paused or idle. */
  state: TaskStateName;
  /** The named agents that work on it, in the workflow's order. */
  agents: TaskAgent[];
  /** The tasks that must be done before it, by id. */
  needs: string[];
};

/** What the person, or an agent for them, wants changed. */
export interface ChangeRequest {
  /** Changes to work items, by number: each is to do again. */
  items?: Array<{number: number; text: string}>;
  /** A change to the task as a whole. */
  text?: string;
}

/** Who was told what the person wants changed. */
export interface ChangesOutcome {
  /** The names of the agents it was sent to. None, and it is kept until work starts. */
  told: string[];
}

/** What archiving or deleting a task would lose or cut short. */
export type WouldLose = Leftovers & {
  /** The names of its agents that still work. */
  working: string[];
};

/** Whether an agent's move was taken, and what to tell it. */
export interface AgentMoveResult {
  taken: boolean;
  message: string;
}

/** What went wrong last is read from these, unless something came after. */
const STORY_STATES = [
  'move_refused',
  // These mean something else happened since.
  'turn_stuck',
  'work_stopped',
  'loop_stopped',
  'moved',
  'item_started',
  'kept_going',
] as const;

/** How long the title of a work item made from a comment can get. */
const TITLE_LENGTH = 80;

/**
 * A project's board: its tasks, where they are, and what the person and the
 * agents do with them. The workflow decides what happens; the person can
 * always drag a task anywhere its On before move chains allow.
 */
export class BoardService {
  private readonly projectRepository: ProjectRepository;
  private readonly taskRepository: TaskRepository;
  private readonly workItemRepository: WorkItemRepository;
  private readonly testCaseRepository: TestCaseRepository;
  private readonly questionRepository: QuestionRepository;
  private readonly factRepository: FactRepository;
  private readonly taskService: TaskService;
  private readonly workflowService: WorkflowService;
  private readonly sessionService: SessionService;
  private readonly codingAgentService: Pick<CodingAgentService, 'settingsFor'>;
  private readonly workItemService: Pick<WorkItemService, 'addWorkItem'>;
  private readonly worktreeService: Pick<WorktreeService, 'leftovers'>;
  private readonly graphRunner: GraphRunner;
  private readonly workItemTurns: WorkItemTurns;
  private readonly boardEvents: BoardEvents;

  constructor({
    projectRepository,
    taskRepository,
    workItemRepository,
    testCaseRepository,
    questionRepository,
    factRepository,
    taskService,
    workflowService,
    sessionService,
    codingAgentService,
    workItemService,
    worktreeService,
    graphRunner,
    workItemTurns,
    boardEvents,
  }: BoardServiceDeps) {
    this.projectRepository = projectRepository;
    this.taskRepository = taskRepository;
    this.workItemRepository = workItemRepository;
    this.testCaseRepository = testCaseRepository;
    this.questionRepository = questionRepository;
    this.factRepository = factRepository;
    this.taskService = taskService;
    this.workflowService = workflowService;
    this.sessionService = sessionService;
    this.codingAgentService = codingAgentService;
    this.workItemService = workItemService;
    this.worktreeService = worktreeService;
    this.graphRunner = graphRunner;
    this.workItemTurns = workItemTurns;
    this.boardEvents = boardEvents;
  }

  /** The project's tasks by number, each with everything its card says. */
  async listTasks(projectId: string): Promise<BoardTask[]> {
    const tasks = await this.taskService.listTasks(projectId);
    return Promise.all(tasks.map(task => this.cardOf(task)));
  }

  /** One task, with everything its card says. */
  async getTask(taskId: string): Promise<BoardTask> {
    return this.cardOf(await this.task(taskId));
  }

  /**
   * Calls `watcher` with the project's tasks now, and again each time one
   * changes: it is made, edited, moved or removed, one of its work items,
   * test cases or questions changes, or one of its agents starts or stops.
   * Changes close together are read once.
   */
  watchBoard(
    projectId: string,
    watcher: (tasks: BoardTask[]) => void,
  ): () => void {
    let watching = true;
    let reading: Promise<void> | null = null;
    const cards = new Map<string, BoardTask>();
    const changed = new Set<string>();
    let all = true;
    const read = async () => {
      while (watching && (all || changed.size > 0)) {
        if (all) {
          all = false;
          changed.clear();
          const tasks = await this.listTasks(projectId);
          cards.clear();
          for (const task of tasks) cards.set(task.id, task);
        } else {
          const ids = [...changed];
          changed.clear();
          for (const id of ids) {
            const task = await this.taskService.getTask(id);
            if (task?.projectId === projectId) {
              cards.set(id, await this.cardOf(task));
            } else {
              cards.delete(id);
            }
          }
        }
        if (watching) {
          watcher([...cards.values()].sort((a, b) => a.number - b.number));
        }
      }
    };
    const reread = () => {
      // A project deleted while it is watched has nothing more to tell.
      reading ??= Promise.resolve()
        .then(read)
        .catch(() => {})
        .finally(() => {
          reading = null;
          if (watching && changed.size > 0) reread();
        });
    };
    const stopBoard = this.boardEvents.watch(taskId => {
      changed.add(taskId);
      reread();
    });
    const stopStatus = this.sessionService.onStatus(sessionId => {
      this.sessionService.getSession(sessionId).then(
        ({taskId}) => {
          if (taskId === null) return;
          changed.add(taskId);
          reread();
        },
        () => {},
      );
    });
    reread();
    return () => {
      watching = false;
      stopBoard();
      stopStatus();
    };
  }

  /**
   * Moves a task to a column, by its name or id, for the person. The
   * workflow may refuse it.
   */
  async moveTask(taskId: string, to: string): Promise<MoveOutcome> {
    const task = await this.task(taskId);
    const column = await this.column(task.projectId, to);
    await this.graphRunner.personActed(taskId);
    return this.graphRunner.moveTask(taskId, column.id, 'person');
  }

  /**
   * Why each of the board's columns would refuse the task if the person
   * moved it there, by column id: `null` where it wouldn't.
   */
  async moveChecks(taskId: string): Promise<Record<string, string | null>> {
    return this.graphRunner.refusals(await this.task(taskId), 'person');
  }

  /**
   * An agent working on a task asks to move it. In a mode that asks before
   * it acts, the person must have told it to, or a rule of the project must
   * say so; to a done column, always. It moves once the agent's turn ends.
   */
  async moveForAgent(
    sessionId: string,
    to: string,
    {
      toldByPerson = false,
      rule,
    }: {toldByPerson?: boolean; rule?: string | undefined} = {},
  ): Promise<AgentMoveResult> {
    const session = await this.sessionService.getSession(sessionId);
    if (session.taskId === null || session.agentId === null) {
      throw new NotAnAgentSessionError(sessionId);
    }
    const task = await this.task(session.taskId);
    const column = await this.column(task.projectId, to);
    const no = (message: string) => ({taken: false, message});
    if (column.id === task.columnId) {
      return no(`${task.key} is in "${column.name}" already.`);
    }
    const cause = this.sessionService.currentCause(sessionId);
    if (toldByPerson && !cause?.byPerson) {
      return no(
        'Nothing the person said to you this turn told you to. Ask them with ask_question, end your turn, and move it once they say yes.',
      );
    }
    if (rule !== undefined) {
      const fact = await this.factRepository.getFactByKey(
        task.projectId,
        rule.trim(),
      );
      if (!fact?.key.startsWith('rule.')) {
        return no(`The project has no rule "${rule}".`);
      }
    }
    if (!toldByPerson && rule === undefined) {
      if (column.category === 'done') {
        return no(
          `Moving it to "${column.name}" is the person's to do. Ask them with ask_question, and move it once they say yes.`,
        );
      }
      const board = await this.workflowService.boardOf(task.projectId);
      const agent = board?.agents.find(a => a.id === session.agentId);
      const {mode} = await this.codingAgentService.settingsFor(session.agent, {
        mode: agent?.mode ?? null,
        model: null,
        effort: null,
        autoCompact: null,
      });
      if (!actsAlone(mode)) {
        return no(
          `Ask the person first: ask_question whether to move ${task.key} to "${column.name}", end your turn, and move it with told_by_person once they say yes.`,
        );
      }
    }
    const refusal = await this.graphRunner.checkMove(task, column.id, 'agent');
    if (refusal !== null) {
      // The agent hears why now; the task's story keeps it.
      const from = await this.column(task.projectId, task.columnId ?? '').catch(
        () => null,
      );
      await this.log(task, 'move_refused', {
        from: from?.name ?? null,
        to: column.name,
        by: 'agent',
        agent: await this.agentOf(task, sessionId),
        message: refusal,
        told: true,
      });
      return no(`It can't move there: ${refusal}`);
    }
    this.graphRunner.moveAfterTurn(sessionId, {
      taskId: task.id,
      toColumnId: column.id,
    });
    return {
      taken: true,
      message: `${task.key} moves to "${column.name}" once your turn ends.`,
    };
  }

  /**
   * The person comments on a task: it's in its story, and the agents they
   * name with an @ answer it, or else the last one on the task. It interrupts
   * what they are on, which they then carry on with. Pictures and files on it go with it, and a
   * comment may be those only. Once the task is archived or cancelled, no one reads it.
   */
  async commentOnTask(
    taskId: string,
    text: string,
    images: PromptImage[] = [],
    files: PromptFile[] = [],
  ): Promise<void> {
    const said = text.trim();
    if (said === '' && images.length === 0 && files.length === 0) {
      throw new BlankCommentError();
    }
    const task = await this.task(taskId);
    const board = await this.workflowService.boardOf(task.projectId);
    await this.graphRunner.personActed(taskId);
    await this.log(task, 'comment', {
      text: said,
      ...(images.length > 0 && {images}),
      ...(files.length > 0 && {files}),
    });
    await this.graphRunner.fire(taskId, 'comment_added', {
      mentions: mentionsIn(said, board?.agents ?? []).map(a => a.id),
      values: {comment: said},
      images,
      ...(files.length > 0 && {files}),
    });
  }

  /** The agent that would answer a comment that names none, by name. */
  async answererOf(taskId: string): Promise<string | null> {
    const agent = await this.graphRunner.answererOf(await this.task(taskId));
    return agent?.name ?? null;
  }

  /**
   * Asks for changes to what was done: the work items named are to do again.
   * The task stays in its column. From the person, each goes straight to the
   * agent that did it, and a change to the task as a whole to the last one
   * on the task; before one has worked on it, that is kept as a new work
   * item. An agent only leaves them to do: the workflow goes on from there.
   * `askedBy` is the session of the agent that asks; without it, the person does.
   */
  async requestChanges(
    taskId: string,
    {items = [], text = ''}: ChangeRequest,
    askedBy?: string,
  ): Promise<ChangesOutcome> {
    const task = await this.task(taskId);
    const closed = closedReason(task);
    if (closed !== null) throw new TaskClosedError(task.key, closed);
    const whole = text.trim();
    const asked: Array<{item: WorkItemRecord; text: string}> = [];
    for (const {number, text: change} of items) {
      if (change.trim() === '') throw new BlankRequestError();
      asked.push({item: await this.item(taskId, number), text: change.trim()});
    }
    if (asked.length === 0 && whole === '') throw new BlankRequestError();
    for (const {item, text: change} of asked) {
      // Read again: the same work item may be asked to change twice.
      const now = await this.workItemRepository.getWorkItem(item.id);
      await this.workItemRepository.updateWorkItem(item.id, {
        request: now?.request ? `${now.request}\n\n${change}` : change,
        // One being done now is done again once its agent is through.
        ...(now?.status === 'done' && {status: 'todo'}),
      });
    }
    const asks =
      askedBy === undefined ? await this.asksFor(task, asked, whole) : [];
    if (whole !== '' && !asks.some(ask => ask.whole)) {
      await this.workItemRepository.createWorkItem({
        taskId,
        title: titleFrom(whole),
        description: whole,
        milestoneId: null,
        goalIds: [],
        labelIds: [],
      });
    }
    await this.log(task, 'changes_requested', {
      ...(askedBy === undefined
        ? {by: 'person'}
        : {by: 'agent', agent: await this.agentOf(task, askedBy)}),
      items: asked.map(({item, text: change}) => ({
        number: item.number,
        text: change,
      })),
      ...(whole !== '' && {text: whole}),
    });
    if (askedBy !== undefined) {
      this.workItemTurns.gotFurther(askedBy);
      return {told: []};
    }
    await this.graphRunner.personActed(taskId);
    const told = await this.graphRunner.askForChanges(
      taskId,
      asks.map(({agentId, text: said}) => ({agentId, text: said})),
    );
    return {told};
  }

  /**
   * What each agent is told of what the person wants changed. Nothing while
   * the task hasn't started.
   */
  private async asksFor(
    task: TaskState,
    asked: Array<{item: WorkItemRecord; text: string}>,
    whole: string,
  ): Promise<Array<{agentId: string; text: string; whole: boolean}>> {
    const board = await this.workflowService.boardOf(task.projectId);
    const column = board?.columns.find(c => c.id === task.columnId);
    if (!board || !column || column.category === 'unstarted') return [];
    const last =
      task.lastAgentId === null
        ? null
        : ((await this.graphRunner.answererOf(task))?.id ?? null);
    const parts = new Map<string, {items: typeof asked; whole: boolean}>();
    const partOf = (agentId: string) => {
      const part = parts.get(agentId) ?? {items: [], whole: false};
      parts.set(agentId, part);
      return part;
    };
    for (const one of asked) {
      const doer = await this.workItemTurns.doerOf(one.item);
      const agentId = board.agents.some(a => a.id === doer) ? doer : last;
      if (agentId !== null) partOf(agentId).items.push(one);
    }
    if (whole !== '' && last !== null) partOf(last).whole = true;
    return [...parts].map(([agentId, part]) => ({
      agentId,
      whole: part.whole,
      text: changesText(task.key, part.items, part.whole ? whole : ''),
    }));
  }

  /** What would be lost or cut short if the task were archived or deleted now. */
  async wouldLose(taskId: string): Promise<WouldLose> {
    const task = await this.getTask(taskId);
    return {
      ...(await this.worktreeService.leftovers(taskId)),
      working: task.agents.filter(a => a.running).map(a => a.name),
    };
  }

  /** A named agent adds a work item to its task. */
  async addWorkItem(
    sessionId: string,
    input: {title: string; description?: string | undefined},
  ): Promise<WorkItemRecord> {
    const {taskId} = await this.sessionService.getSession(sessionId);
    if (taskId === null) throw new NotAnAgentSessionError(sessionId);
    const item = await this.workItemService.addWorkItem(taskId, {
      title: input.title,
      ...(input.description !== undefined && {description: input.description}),
    });
    this.workItemTurns.gotFurther(sessionId);
    return item;
  }

  /**
   * A named agent turns one of its task's work items on: until it finishes
   * it, what changes in the folder is its work. See WorkItemTurns.
   */
  async startWorkItem(
    sessionId: string,
    number: number,
  ): Promise<WorkItemRecord> {
    const {taskId} = await this.sessionService.getSession(sessionId);
    if (taskId === null) throw new NotAnAgentSessionError(sessionId);
    const agent = await this.agentOf(await this.task(taskId), sessionId);
    return this.workItemTurns.start(sessionId, number, agent);
  }

  /** A named agent turns off the work item it is through with, with a note. */
  finishWorkItem(
    sessionId: string,
    note: string,
    number?: number,
  ): Promise<TurnedOff> {
    return this.workItemTurns.finish(sessionId, note, number);
  }

  /** The person stops one of the task's agents, until they say to go on. */
  async stopAgent(taskId: string, agentId: string): Promise<void> {
    await this.task(taskId);
    await this.graphRunner.stopAgent(taskId, agentId);
  }

  /** Has an agent that stopped go on. Resolves with why it can't, or `null`. */
  async continueAgent(taskId: string, agentId: string): Promise<string | null> {
    await this.task(taskId);
    await this.graphRunner.personActed(taskId);
    return this.graphRunner.continueAgent(taskId, agentId);
  }

  /** A named agent was told to stop or wait: it is paused once its turn ends. */
  async pauseSelf(sessionId: string, reason = ''): Promise<void> {
    const {taskId, agentId} = await this.sessionService.getSession(sessionId);
    if (taskId === null || agentId === null) {
      throw new NotAnAgentSessionError(sessionId);
    }
    this.graphRunner.pause(sessionId, reason);
  }

  /**
   * A paused named agent was told to go on. Resolves with what it was told
   * before it stopped, or `null` if it wasn't paused.
   */
  async resumeSelf(sessionId: string): Promise<string | null> {
    const {taskId, agentId} = await this.sessionService.getSession(sessionId);
    if (taskId === null || agentId === null) {
      throw new NotAnAgentSessionError(sessionId);
    }
    return this.graphRunner.resume(taskId, agentId, sessionId);
  }

  /**
   * Runs the project on another workflow. Its tasks go to the column of the
   * same name and kind there, or else to the first of the same kind. Refused
   * while its agents work.
   */
  async useWorkflow(projectId: string, workflowId: string): Promise<void> {
    const project = await this.projectRepository.getProject(projectId);
    if (project === null) throw new ProjectNotFoundError(projectId);
    if (project.workflowId === workflowId) return;
    const {columns} = await this.workflowService.getWorkflow(workflowId);
    const before = await this.workflowService.columnsOf(projectId);
    const tasks = await this.taskService.listTasks(projectId);
    const busy: string[] = [];
    for (const task of tasks) {
      const sessions = await this.agentSessions(task.id);
      const items = await this.workItemRepository.listWorkItemsByTask(task.id);
      if (
        sessions.some(s => s.status !== 'idle' || s.queued.length > 0) ||
        items.some(item => item.status === 'active')
      ) {
        busy.push(task.key);
      }
    }
    if (busy.length > 0) throw new ProjectBusyError(busy);
    await this.projectRepository.updateProject(projectId, {workflowId});
    for (const task of tasks) {
      const was = before.find(c => c.id === task.columnId);
      await this.taskRepository.updateTask(task.id, {
        columnId: sameColumn(was, columns)?.id ?? null,
        lastAgentId: null,
        heldSends: [],
        sendCounts: {},
      });
      this.boardEvents.changed(task.id);
    }
  }

  private async cardOf(task: TaskState): Promise<BoardTask> {
    const items = await this.workItemRepository.listWorkItemsByTask(task.id);
    const cases = (
      await Promise.all(
        items.map(item =>
          this.testCaseRepository.listTestCasesByWorkItem(item.id),
        ),
      )
    ).flat();
    const sessions = await this.agentSessions(task.id);
    const open = closedReason(task) === null;
    const needs = await this.taskRepository.listNeedsByProject(task.projectId);
    return {
      ...task,
      workItems: items.map(({number, title, status}) => ({
        number,
        title,
        status,
      })),
      tests: {
        passed: cases.filter(c => c.status === 'passed').length,
        total: cases.length,
      },
      sessions,
      attention: open ? await this.attentionOf(task, sessions) : null,
      state: open ? await this.graphRunner.stateOf(task.id) : 'idle',
      agents: await this.agentsOf(task, sessions),
      needs: needs.filter(n => n.taskId === task.id).map(n => n.needsId),
    };
  }

  /** What each named agent with a session on the task is doing. */
  private async agentsOf(
    task: TaskState,
    sessions: SessionState[],
  ): Promise<TaskAgent[]> {
    const board = await this.workflowService.boardOf(task.projectId);
    const open = (
      await this.questionRepository.listQuestionsByTask(task.id)
    ).filter(q => q.answeredAt === null);
    const rows = (board?.agents ?? []).map(async ({id, name, agent}) => {
      const session = sessions.findLast(s => s.agentId === id);
      const held = task.heldSends.find(h => h.agentId === id);
      // One it was held back from before a new conversation began still shows.
      if (!session && !held) return [];
      const row = {
        id,
        name,
        agent,
        sessionId: session?.id ?? null,
        running: false,
        message: null,
        question: null,
        canContinue: false,
      };
      const since = async (type: string) =>
        session
          ? ((await this.sessionService.latestEvent(session.id, [type]))
              ?.createdAt ?? null)
          : null;
      if (session?.status === 'waiting') {
        const at = await since('permission_asked');
        return [{...row, why: 'permission' as const, at}];
      }
      if (session && (session.status !== 'idle' || session.queued.length > 0)) {
        return [{...row, running: true, why: null, at: await since('prompt')}];
      }
      const asked = session && open.find(q => q.sessionId === session.id);
      if (asked || held?.why === 'waits') {
        const question = asked ?? open[0];
        return [
          {
            ...row,
            why: 'question' as const,
            question: question?.number ?? null,
            at: question?.createdAt ?? null,
          },
        ];
      }
      if (held) {
        return [
          {
            ...row,
            why: held.why as Exclude<HeldReason, 'waits'>,
            message: held.message ?? null,
            at: new Date(held.at),
            canContinue: closedReason(task) === null,
          },
        ];
      }
      return [{...row, why: 'finished' as const, at: await since('stop')}];
    });
    return (await Promise.all(rows)).flat();
  }

  private async attentionOf(
    task: TaskState,
    sessions: SessionState[],
  ): Promise<Attention | null> {
    const questions = (
      await this.questionRepository.listQuestionsByTask(task.id)
    ).filter(q => q.answeredAt === null);
    const [question] = questions;
    // One the person or a chat put in the plan waits too.
    if (question) {
      return {
        kind: 'question',
        message:
          questions.length === 1
            ? question.text
            : `${questions.length} questions wait for your answer.`,
        at: question.createdAt,
      };
    }
    const asking = sessions.find(s => s.status === 'waiting');
    if (asking) {
      const asked = await this.sessionService.latestEvent(asking.id, [
        'permission_asked',
      ]);
      return {
        kind: 'permission',
        message: 'An agent asks for permission.',
        at: asked?.createdAt ?? asking.updatedAt,
      };
    }
    if (sessions.some(s => s.status !== 'idle' || s.queued.length > 0)) {
      return null;
    }
    const held = task.heldSends.find(h => h.why !== 'waits');
    if (held) {
      const board = await this.workflowService.boardOf(task.projectId);
      const agent =
        board?.agents.find(a => a.id === held.agentId)?.name ?? 'An agent';
      return {
        kind: 'stopped',
        message: stoppedText(agent, held),
        at: new Date(held.at),
      };
    }
    const story = await this.sessionService.storyOf(task);
    const last = await this.sessionService.latestEvent(story.id, STORY_STATES);
    return last === null ? null : attentionFrom(last);
  }

  /** The name of the workflow's agent a session of the task is. */
  private async agentOf(task: TaskState, sessionId: string): Promise<string> {
    const {agentId} = await this.sessionService.getSession(sessionId);
    const board = await this.workflowService.boardOf(task.projectId);
    return board?.agents.find(a => a.id === agentId)?.name ?? 'An agent';
  }

  /** The task's named agents' sessions, but those that were cleared. */
  private async agentSessions(taskId: string): Promise<SessionState[]> {
    const sessions = await this.sessionService.listTaskSessions(taskId);
    return sessions.filter(s => s.agentId !== null && s.clearedAt === null);
  }

  private async log(
    task: TaskState,
    type: string,
    data: Record<string, unknown>,
  ): Promise<void> {
    const story = await this.sessionService.storyOf(task);
    await this.sessionService.log(story.id, type, data);
    this.boardEvents.changed(task.id);
  }

  /** The board's column by its name or id. */
  private async column(projectId: string, to: string): Promise<ColumnRecord> {
    const columns = await this.workflowService.columnsOf(projectId);
    const wanted = to.trim().toLowerCase();
    const column =
      columns.find(c => c.id === to) ??
      columns.find(c => c.name.toLowerCase() === wanted);
    if (!column) {
      throw new UnknownColumnError(
        to.trim(),
        columns.map(c => c.name),
      );
    }
    return column;
  }

  private async task(id: string): Promise<TaskState> {
    const task = await this.taskService.getTask(id);
    if (task === null) throw new TaskNotFoundError(id);
    return task;
  }

  private async item(taskId: string, number: number): Promise<WorkItemRecord> {
    const item = await this.workItemRepository.getWorkItemByNumber(
      taskId,
      number,
    );
    if (item === null) throw new WorkItemNotFoundError(number);
    return item;
  }
}

/** Why an agent is stopped, in a few words, like `Build stopped by you`. */
function stoppedText(agent: string, {why, message}: HeldSend): string {
  switch (why) {
    case 'failed':
      return `${agent} failed: ${message ?? 'its turn ended early'}`;
    case 'told':
      return `${agent} paused: ${message ?? 'you told it to wait'}`;
    case 'loop':
      return `${agent} stopped: it ${message ?? 'went round too often on its own'}`;
    case 'unanswered':
      return `${agent} stopped: its question was removed`;
    default:
      return message === undefined
        ? `${agent} stopped by you`
        : `${agent} stopped: ${message}`;
  }
}

/** What a task's latest state in its story says waits on the person. */
function attentionFrom({
  type,
  data,
  createdAt: at,
}: SessionEventRecord): Attention | null {
  const {message, to, told} = (data ?? {}) as Record<string, unknown>;
  const said = typeof message === 'string' ? message : '';
  switch (type) {
    case 'move_refused':
      // An agent that was told why sees to it itself.
      if (told === true) return null;
      return {
        kind: 'refused',
        message: `Not moved to ${String(to)}. ${said}`,
        at,
      };
    default:
      return null;
  }
}

/**
 * Whether an agent in this mode acts without asking first. Modes are the
 * coding agents' own; one that only edits files by itself still asks.
 */
export function actsAlone(mode: string | undefined): boolean {
  return (
    mode !== undefined &&
    /auto|bypass|yolo|dont.?ask/i.test(mode) &&
    !/edit/i.test(mode)
  );
}

/** The agents a comment names, like `@Reviewer`, each once. */
export function mentionsIn<T extends Pick<WorkflowAgentRecord, 'name'>>(
  text: string,
  agents: readonly T[],
): T[] {
  let rest = text.toLowerCase();
  // Longest first, so `@Build lead` isn't taken for Build.
  return [...agents]
    .sort((a, b) => b.name.length - a.name.length)
    .filter(({name}) => {
      const mention = new RegExp(
        `(^|[^\\p{L}\\p{N}])@${escaped(name.toLowerCase())}(?![\\p{L}\\p{N}])`,
        'gu',
      );
      if (!mention.test(rest)) return false;
      rest = rest.replace(mention, '$1');
      return true;
    });
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** What an agent is told of the changes the person wants, in their words. */
function changesText(
  key: string,
  items: Array<{item: WorkItemRecord; text: string}>,
  whole: string,
): string {
  const numbers = [...new Set(items.map(({item}) => `W${item.number}`))];
  return [
    `The person asks for changes on ${key}.`,
    ...items.map(({item, text}) => `W${item.number}, ${item.title}:\n${text}`),
    ...(whole === '' ? [] : [whole]),
    ...(numbers.length === 0
      ? []
      : [
          numbers.length === 1
            ? `${listed(numbers)} is to do again: turn it on with start_work_item first.`
            : `${listed(numbers)} are to do again: turn each on with start_work_item first.`,
        ]),
  ].join('\n\n');
}

/** `W1`, `W1 and W2`, `W1, W2 and W3`. */
function listed(names: string[]): string {
  return names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/** Where a task goes on another board: the same name and kind, else the first of the same kind. */
function sameColumn(
  was: ColumnRecord | undefined,
  columns: Workflow['columns'],
): ColumnRecord | undefined {
  const name = was?.name.trim().toLowerCase();
  const category = was?.category ?? 'unstarted';
  return (
    columns.find(
      c => c.name.trim().toLowerCase() === name && c.category === category,
    ) ??
    columns.find(c => c.category === category) ??
    columns[0]
  );
}

/** A work item's title from what was asked: its first line, cut at a word. */
function titleFrom(text: string): string {
  const line = text.split('\n')[0]?.trim() ?? text;
  if (line.length <= TITLE_LENGTH) return line;
  const cut = line.slice(0, TITLE_LENGTH);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 40)).trimEnd()}…`;
}
