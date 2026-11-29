import type {
  PermissionDecision,
  PermissionRequest,
  SessionOptions,
} from '@tukod/infra-agent';
import type {
  ColumnRecord,
  SessionEventRecord,
  SessionRecord,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import {ProjectNotFoundError} from '../projects/project.errors';
import {readOnly, type ProjectService} from '../projects/project.service';
import type {
  SessionScopes,
  SessionService,
  SessionState,
} from '../sessions/session.service';
import {
  describeTask,
  type TaskTextServices,
  testCaseText,
} from '../tasks/task.tools';
import type {TaskService, TaskState} from '../tasks/task.service';
import {NoWorktreeError, TaskNotFoundError} from '../tasks/task.errors';
import {WorkItemNotFoundError} from '../tasks/work-item.errors';
import type {BoardService, BoardWorkItem} from './board.service';
import {
  NotAWorkItemSessionError,
  NoWorkItemSessionError,
  OwnWorkItemError,
  UnknownColumnError,
} from './board.errors';
import {workItemTools} from './work-item.tools';

export interface WorkItemSessionServiceDeps extends TaskTextServices {
  projectService: ProjectService;
  taskService: TaskService;
  workItemRepository: WorkItemRepository;
  sessionService: SessionService;
  boardService: BoardService;
}

/** A work item, and the task it is in. */
export interface WorkItemScope {
  task: TaskState;
  item: WorkItemRecord;
}

/** Part of a work item's story, by event number: both ends included. */
export interface EventRange {
  from?: number;
  to?: number;
}

/** How many events of a work item's story an agent gets when it names no range. */
const STORY_EVENTS = 50;

/** How long an agent waits for another work item, at most. */
export const WAIT_MINUTES = 10;

/**
 * The sessions that work on work items. Each starts in its task's worktree,
 * able to reach the project's own folder and its other folders too, told the
 * project, the task and the work item, with tools to finish it, mark its test
 * cases, ask the person, and keep up with the task's other work items: see
 * them, read their stories, wait for them, and tell their agents things. What
 * it may change follows the column the work item is in at the time.
 */
export class WorkItemSessionService {
  private readonly projectService: ProjectService;
  private readonly taskService: TaskService;
  private readonly workItemRepository: WorkItemRepository;
  private readonly sessionService: SessionService;
  private readonly boardService: BoardService;
  private readonly textServices: TaskTextServices;

  constructor({
    projectService,
    taskService,
    workItemRepository,
    sessionService,
    boardService,
    questionService,
    milestoneService,
    goalService,
    workItemService,
    workflowService,
    testCaseService,
    tagService,
  }: WorkItemSessionServiceDeps) {
    this.projectService = projectService;
    this.taskService = taskService;
    this.workItemRepository = workItemRepository;
    this.sessionService = sessionService;
    this.boardService = boardService;
    this.textServices = {
      questionService,
      milestoneService,
      goalService,
      workItemService,
      workflowService,
      testCaseService,
      tagService,
    };
  }

  /**
   * How a work item's session starts: in its task's worktree. A task whose
   * worktree was removed has none to start in.
   */
  async sessionOptions(session: SessionRecord): Promise<SessionOptions> {
    if (session.workItemId === null) {
      throw new NotAWorkItemSessionError(session.id);
    }
    const {task, item} = await this.scope(session.workItemId);
    const project = await this.projectService.getProject(task.projectId);
    if (project === null) throw new ProjectNotFoundError(task.projectId);
    const cwd = task.worktreePath;
    if (cwd === null) throw new NoWorktreeError(task.key);
    const others =
      project.folders.length > 0 ? `, and ${project.folders.join(', ')}` : '';
    return {
      cwd,
      additionalDirectories: [project.path, ...project.folders],
      systemPrompt: {
        mode: 'append',
        text: [
          `You are an agent in tukod working on W${item.number} of the task ${task.key}, "${task.title}", in the project "${project.name}".`,
          `You work in ${cwd}: the task's worktree, a copy of the project's repo made for this task. You can also reach the project's own folder, ${project.path}${others}.`,
          "The agents of the task's other work items work in the same worktree, maybe at the same time as you. If something odd happens, like files changing that you didn't change or a build breaking in code you didn't touch, see what their agents are doing with get_work_item_events before going on, and tell them with send_to_work_item.",
          "tukod makes no branches or commits, and merges nothing: do those the way the project's rules say. Once the task's work is merged, call task_merged: the worktree is removed when your turn ends, and its branches stay.",
          'What you may do follows the column the work item is in: in some you can change the code and run commands, in others you can only read. Each time it comes into a column, you are told what that column wants.',
          'When your part is done, call finish_work_item with a short note of what you did. tukod then runs the checks and tells you how they went; if one fails, fix it and call finish_work_item again.',
          "Mark each of the work item's test cases with set_test_result, from what the check's output shows.",
          "See any of the task's work items with get_work_item, and wait for one to be idle or reach a column with wait_for_work_item.",
          'Ask the person with ask_question when something is theirs to decide.',
          'Below are the project, the task and your work item as they were when this session started. Call get_task or get_work_item to see them as they are now.',
          '',
          await this.projectService.describeProject(project.id),
          '',
          await describeTask(this.textServices, task),
          '',
          await this.describeWorkItem(item.id),
        ].join('\n'),
      },
      tools: workItemTools(
        {
          workItemSessionService: this,
          boardService: this.boardService,
          textServices: this.textServices,
        },
        {sessionId: session.id, workItemId: item.id},
      ),
      canUseTool: request => this.decide(item.id, request),
    };
  }

  /** The work item and its task, as they are now. */
  async scope(workItemId: string): Promise<WorkItemScope> {
    const item = await this.workItemRepository.getWorkItem(workItemId);
    if (item === null) throw new Error('The work item is gone.');
    const task = await this.taskService.getTask(item.taskId);
    if (task === null) throw new TaskNotFoundError(item.taskId);
    return {task, item};
  }

  /**
   * One of the task's work items as text for an agent: where it is, what its
   * agent is doing, its outcome and its test cases. Without a number, the
   * agent's own.
   */
  async describeWorkItem(
    ownWorkItemId: string,
    number?: number,
  ): Promise<string> {
    const {task, item: own} = await this.scope(ownWorkItemId);
    const item =
      number === undefined || number === own.number
        ? own
        : await this.taskItem(task.id, number);
    const yours = item.id === own.id;
    const columns = await this.textServices.workflowService.listBoardColumns(
      task.id,
    );
    const column = columns.find(c => c.id === item.columnId);
    const sessions = await this.sessionService.listWorkItemSessions(item.id);
    const pending = item.pendingTransitionId
      ? (
          await this.textServices.workflowService.getBoard(task.id)
        )?.transitions.find(t => t.id === item.pendingTransitionId)
      : undefined;
    const testCases = await this.textServices.testCaseService.listTestCases(
      task.id,
      item.number,
    );
    const who = yours ? 'you' : 'its agent';
    const access = column
      ? ` (${column.kind === 'manual' ? 'worked by the person; ' : ''}${who} can ${column.canEdit ? 'change the code' : 'only read'})`
      : '';
    return [
      yours
        ? `# Your work item: W${item.number} of ${task.key}`
        : `# W${item.number} of ${task.key}`,
      `Title: ${item.title}`,
      `Description: ${item.description || 'None.'}`,
      `Column: ${column?.name ?? 'none'}${access}`,
      `Agent: ${agentStatus(sessions)}`,
      ...(pending
        ? [`Moving: along "${pending.name}", once its agent's turn ends.`]
        : []),
      `Outcome so far: ${item.outcome ?? 'None yet.'}`,
      '',
      '## Test cases',
      ...(testCases.length > 0
        ? testCases.map(t => `- ${testCaseText(t)}`)
        : ['None yet.']),
    ].join('\n');
  }

  /**
   * A work item's story, whole: what its agents were told and said, the
   * tools they used, its checks and its moves, in order across all its
   * sessions. Events are numbered from 1, and only those in `range` are
   * given, both ends included. With no range, the last 50; with one end, 50
   * from it.
   */
  async getWorkItemEvents(
    taskId: string,
    number: number,
    {from, to}: EventRange = {},
  ): Promise<string> {
    const item = await this.taskItem(taskId, number);
    const columns =
      await this.textServices.workflowService.listBoardColumns(taskId);
    const sessions = await this.sessionService.listWorkItemSessions(item.id);
    const where = new Map(
      sessions.map(s => [
        s.id,
        s.columnId === null
          ? 'own session'
          : `${columns.find(c => c.id === s.columnId)?.name ?? 'a column'} session`,
      ]),
    );
    const order = new Map(sessions.map((s, at) => [s.id, at]));
    const events = (
      await Promise.all(sessions.map(s => this.sessionService.listEvents(s.id)))
    )
      .flat()
      .sort(
        (a, b) =>
          a.createdAt.getTime() - b.createdAt.getTime() ||
          (order.get(a.sessionId) ?? 0) - (order.get(b.sessionId) ?? 0) ||
          a.seq - b.seq,
      );
    const titles = new Map<string, string>();
    const story = events.flatMap(event =>
      storyLine(event, titles).map(
        text =>
          `${stamp(event.createdAt)} [${where.get(event.sessionId) ?? 'session'}] ${text}`,
      ),
    );
    const total = story.length;
    if (total === 0) return `W${number} has no events yet.`;
    let first: number;
    let last: number;
    if (from === undefined && to === undefined) {
      last = total;
      first = Math.max(1, total - STORY_EVENTS + 1);
    } else if (to === undefined) {
      first = from ?? 1;
      last = Math.min(total, first + STORY_EVENTS - 1);
    } else if (from === undefined) {
      last = Math.min(total, to);
      first = Math.max(1, last - STORY_EVENTS + 1);
    } else {
      first = from;
      last = Math.min(total, to);
    }
    if (first > last) {
      return `W${number} has ${total} events, none of them in that range.`;
    }
    return [
      `Events ${first}–${last} of ${total} of W${number}:`,
      ...story
        .slice(first - 1, last)
        .map((line, at) => `${first + at}. ${line}`),
    ].join('\n');
  }

  /**
   * Tells another work item's agent something. It goes to the session that
   * agent works in now, and reaches it once its current turn ends.
   */
  async sendToWorkItem(
    fromWorkItemId: string,
    number: number,
    text: string,
  ): Promise<void> {
    const {task, item: from} = await this.scope(fromWorkItemId);
    if (from.number === number) throw new OwnWorkItemError(number);
    const to = await this.taskItem(task.id, number);
    const sessions = await this.sessionService.listWorkItemSessions(to.id);
    if (sessions.length === 0) throw new NoWorkItemSessionError(number);
    const session = await this.boardService.currentSession(to.id);
    this.sessionService
      .send(
        session.id,
        `A message from the agent working on W${from.number}:\n\n${text.trim()}`,
      )
      .catch(() => {});
  }

  /**
   * Waits until another work item's agent is idle, with no move waiting; or,
   * given a column, until the work item is in it. Gives up after
   * `waitMinutes`. Resolves with where it is.
   */
  async waitForWorkItem(
    fromWorkItemId: string,
    number: number,
    column?: string,
    waitMinutes = WAIT_MINUTES,
  ): Promise<string> {
    const {task, item: from} = await this.scope(fromWorkItemId);
    if (from.number === number) throw new OwnWorkItemError(number);
    const target = await this.taskItem(task.id, number);
    const columns = await this.textServices.workflowService.listBoardColumns(
      task.id,
    );
    const nameOf = (id: string | null) =>
      columns.find(c => c.id === id)?.name ?? 'no column';
    let wanted: ColumnRecord | null = null;
    if (column !== undefined) {
      const name = column.trim();
      wanted =
        columns.find(c => c.name.toLowerCase() === name.toLowerCase()) ?? null;
      if (wanted === null) {
        throw new UnknownColumnError(
          name,
          columns.map(c => c.name),
        );
      }
    }
    const goal = wanted;
    return new Promise(resolve => {
      let last: BoardWorkItem | null = null;
      let done = false;
      let stop = () => {};
      const settle = (text: string) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        stop();
        resolve(text);
      };
      const timer = setTimeout(() => {
        const now = last ?? {...target, sessions: []};
        settle(
          goal
            ? `W${number} is still in "${nameOf(now.columnId)}" after ${waitMinutes} minutes.`
            : `W${number}'s agent is still ${agentStatus(now.sessions)} after ${waitMinutes} minutes, in "${nameOf(now.columnId)}".`,
        );
      }, waitMinutes * 60_000);
      stop = this.boardService.watchBoard(task.id, items => {
        const now = items.find(i => i.id === target.id);
        if (!now) return settle(`W${number} was removed.`);
        last = now;
        if (goal ? now.columnId === goal.id : isIdle(now)) {
          settle(
            goal
              ? `W${number} is in "${goal.name}" now.`
              : `W${number}'s agent is idle now, in "${nameOf(now.columnId)}".`,
          );
        }
      });
    });
  }

  /**
   * The agent says the task is merged: its worktree is removed once the
   * session's turn ends, and its branches stay. The session's log says how
   * that went. Resolves with the worktree's path.
   */
  async taskMerged(sessionId: string, workItemId: string): Promise<string> {
    const {task} = await this.scope(workItemId);
    if (task.worktreePath === null) throw new NoWorktreeError(task.key);
    void this.sessionService
      .afterTurn(sessionId)
      .then(() => this.taskService.removeWorktree(task.id))
      .then(
        path => this.sessionService.log(sessionId, 'worktree_removed', {path}),
        (error: unknown) =>
          this.sessionService.log(sessionId, 'worktree_not_removed', {
            message: error instanceof Error ? error.message : String(error),
          }),
      )
      .catch(() => {});
    return task.worktreePath;
  }

  /** Anything goes in a column that can change the code; elsewhere, reading only. */
  private async decide(
    workItemId: string,
    request: PermissionRequest,
  ): Promise<PermissionDecision> {
    const item = await this.workItemRepository.getWorkItem(workItemId);
    const column = item === null ? null : await this.columnOf(item);
    return column?.canEdit ? 'allow' : readOnly(request);
  }

  private async columnOf(item: WorkItemRecord): Promise<ColumnRecord | null> {
    const columns = await this.textServices.workflowService.listBoardColumns(
      item.taskId,
    );
    return columns.find(c => c.id === item.columnId) ?? null;
  }

  private async taskItem(
    taskId: string,
    number: number,
  ): Promise<WorkItemRecord> {
    const item = await this.workItemRepository.getWorkItemByNumber(
      taskId,
      number,
    );
    if (item === null) throw new WorkItemNotFoundError(number);
    return item;
  }
}

/**
 * Each session's options: its work item's, if it has one, or else its
 * project's. `services` is asked on each call, so they can depend on sessions
 * themselves.
 */
export function sessionScopes(
  services: () => {
    projectService: ProjectService;
    workItemSessionService: WorkItemSessionService;
  },
): SessionScopes {
  return {
    sessionOptions: session =>
      session.workItemId === null
        ? services().projectService.sessionOptions(
            session.projectId,
            session.id,
          )
        : services().workItemSessionService.sessionOptions(session),
  };
}

/** What a work item's agents are doing, from its sessions. */
function agentStatus(sessions: SessionState[]): string {
  if (sessions.length === 0) return 'none yet';
  if (sessions.some(s => s.status === 'waiting')) {
    return 'waiting for the person to answer';
  }
  if (sessions.some(s => s.status === 'working' || s.queued.length > 0)) {
    return 'working';
  }
  return 'idle';
}

/** No agent of it is on a turn or has one queued, and it waits to make no move. */
function isIdle(item: BoardWorkItem): boolean {
  return (
    item.pendingTransitionId === null &&
    item.sessions.every(s => s.status === 'idle' && s.queued.length === 0)
  );
}

/** When an event happened, to the second, in UTC. */
function stamp(at: Date): string {
  return `${at.toISOString().slice(0, 19).replace('T', ' ')}Z`;
}

/** The string at `key`, or `''`. */
function textOf(data: Record<string, unknown>, key: string): string {
  const value = data[key];
  return typeof value === 'string' ? value : '';
}

/** Events that tell nothing about what happened. */
const QUIET = new Set(['usage', 'settings', 'mode', 'setting', 'other']);

/**
 * A log event as one entry of a work item's story, whole, or none for one
 * that tells nothing. `titles` keeps tool calls' titles by id, so their
 * updates can name them.
 */
function storyLine(
  {type, data}: SessionEventRecord,
  titles: Map<string, string>,
): string[] {
  const d = (data ?? {}) as Record<string, unknown>;
  const text = (key: string) => textOf(d, key);
  const tool = (id: string) => titles.get(id) ?? id;
  if (QUIET.has(type)) return [];
  switch (type) {
    case 'prompt':
      return [`told: ${text('text')}`];
    case 'message':
      return [`agent: ${text('text')}`];
    case 'thought':
      return [`agent thought: ${text('text')}`];
    case 'tool_call': {
      const title = text('title') || text('toolCallId');
      titles.set(text('toolCallId'), title);
      return [`tool: ${title}`];
    }
    case 'tool_update': {
      const status = text('status');
      if (text('title')) titles.set(text('toolCallId'), text('title'));
      return status === 'completed' || status === 'failed'
        ? [`tool ${status}: ${tool(text('toolCallId'))}`]
        : [];
    }
    case 'permission_asked': {
      const call = (d.toolCall ?? {}) as Record<string, unknown>;
      titles.set(text('toolCallId'), textOf(call, 'title'));
      return [`asked the person to allow: ${textOf(call, 'title')}`];
    }
    case 'permission':
      return [`permission ${text('decision')}: ${tool(text('toolCallId'))}`];
    case 'plan': {
      const entries = Array.isArray(d.entries) ? d.entries : [];
      return [
        `plan: ${entries
          .map(e => {
            const entry = (e ?? {}) as Record<string, unknown>;
            return `[${textOf(entry, 'status')}] ${textOf(entry, 'content')}`;
          })
          .join('; ')}`,
      ];
    }
    case 'stop':
      return [`turn ended: ${text('stopReason')}`];
    case 'cancel':
      return ['turn stopped'];
    case 'failed':
      return [`turn failed: ${text('message')}`];
    case 'resume_failed':
      return [
        `its earlier conversation couldn't be resumed: ${text('message')}`,
      ];
    case 'moved':
      return [
        `moved from "${text('from')}" to "${text('to')}" along "${text('transition')}", by ${text('by')}`,
      ];
    case 'finished':
      return [`finished: ${text('outcome')}`];
    case 'check_ran': {
      const result =
        d.exitCode === 0
          ? 'passed'
          : d.timedOut === true
            ? 'took too long'
            : `failed with exit code ${String(d.exitCode)}`;
      const output = text('output').trim();
      return [
        `check \`${text('command')}\` ${result}${output ? `. Its output:\n${output}` : ''}`,
      ];
    }
    case 'move_refused':
      return [`"${text('transition')}" refused it: ${text('message')}`];
    case 'action_failed':
      return [
        `${text('action')} failed after "${text('transition')}": ${text('message')}`,
      ];
    case 'move_failed':
      return [`"${text('transition')}" couldn't move it: ${text('message')}`];
    case 'question_asked':
      return [`asked Q${String(d.number)}: ${text('text')}`];
    case 'question_answered':
      return [`Q${String(d.number)} answered: ${text('answer')}`];
    case 'worktree_removed':
      return [`the task's worktree at ${text('path')} was removed`];
    case 'worktree_not_removed':
      return [`the task's worktree couldn't be removed: ${text('message')}`];
    default:
      return [`${type}: ${JSON.stringify(data)}`];
  }
}
