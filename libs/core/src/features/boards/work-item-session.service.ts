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
import type {SessionScopes, SessionService} from '../sessions/session.service';
import {
  describeTask,
  type TaskTextServices,
  testCaseText,
} from '../tasks/task.tools';
import type {TaskService, TaskState} from '../tasks/task.service';
import {TaskNotFoundError} from '../tasks/task.errors';
import {WorkItemNotFoundError} from '../tasks/work-item.errors';
import type {BoardService} from './board.service';
import {
  NotAWorkItemSessionError,
  NoWorkItemSessionError,
  OwnWorkItemError,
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

/** How many lines of another work item's story an agent gets by default. */
const STORY_LINES = 30;

/**
 * The sessions that work on work items. Each starts in its work item's
 * folder, told the project, the task and the work item, with tools to finish
 * it, mark its test cases, ask the person, and keep up with the task's other
 * work items: read what their agents are doing, and tell them things. What it
 * may change follows the column the work item is in at the time.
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

  /** How a work item's session starts. */
  async sessionOptions(session: SessionRecord): Promise<SessionOptions> {
    if (session.workItemId === null) {
      throw new NotAWorkItemSessionError(session.id);
    }
    const {task, item} = await this.scope(session.workItemId);
    const project = await this.projectService.getProject(task.projectId);
    if (project === null) throw new ProjectNotFoundError(task.projectId);
    const cwd = item.worktreePath ?? project.path;
    const branch = item.branch;
    return {
      cwd,
      additionalDirectories: project.folders,
      systemPrompt: {
        mode: 'append',
        text: [
          `You are an agent in tukod working on W${item.number} of the task ${task.key}, "${task.title}", in the project "${project.name}".`,
          `You work in ${cwd}${branch ? `, on the branch ${branch}` : ''}.`,
          'What you may do follows the column the work item is in: in some you can change the code and run commands, in others you can only read. Each time it comes into a column, you are told what that column wants.',
          'When your part is done, call finish_work_item with a short note of what you did. tukod then runs the checks and tells you how they went; if one fails, fix it and call finish_work_item again.',
          "Mark each of the work item's test cases with set_test_result, from what the check's output shows.",
          "The task's other work items may be worked on at the same time, each by its own agent. See what one is doing with read_work_item_events, and tell its agent something with send_to_work_item.",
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

  /** A work item as text for its agent: where it is, its outcome, its test cases. */
  async describeWorkItem(workItemId: string): Promise<string> {
    const {task, item} = await this.scope(workItemId);
    const column = await this.columnOf(item);
    const testCases = await this.textServices.testCaseService.listTestCases(
      task.id,
      item.number,
    );
    return [
      `# Your work item: W${item.number} of ${task.key}`,
      `Title: ${item.title}`,
      `Description: ${item.description || 'None.'}`,
      `Column: ${column?.name ?? 'none'}${column ? (column.canEdit ? ' (you can change the code)' : ' (you can only read)') : ''}`,
      `Outcome so far: ${item.outcome ?? 'None yet.'}`,
      '',
      '## Test cases',
      ...(testCases.length > 0
        ? testCases.map(t => `- ${testCaseText(t)}`)
        : ['None yet.']),
    ].join('\n');
  }

  /**
   * What another work item's agents have done, shortly: what they were told,
   * what they said, the tools they used, and how it moved. The last `last`
   * lines.
   */
  async readWorkItemEvents(
    taskId: string,
    number: number,
    last = STORY_LINES,
  ): Promise<string> {
    const item = await this.workItemRepository.getWorkItemByNumber(
      taskId,
      number,
    );
    if (item === null) throw new WorkItemNotFoundError(number);
    const sessions = await this.sessionService.listWorkItemSessions(item.id);
    const events = (
      await Promise.all(sessions.map(s => this.sessionService.listEvents(s.id)))
    )
      .flat()
      .sort(
        (a, b) =>
          a.createdAt.getTime() - b.createdAt.getTime() || a.seq - b.seq,
      );
    const lines = events.flatMap(shortLine);
    return lines.length > 0 ? lines.slice(-last).join('\n') : 'Nothing yet.';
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
    const to = await this.workItemRepository.getWorkItemByNumber(
      task.id,
      number,
    );
    if (to === null) throw new WorkItemNotFoundError(number);
    const sessions = await this.sessionService.listWorkItemSessions(to.id);
    const session = sessions.at(-1);
    if (!session) throw new NoWorkItemSessionError(number);
    this.sessionService
      .send(
        session.id,
        `A message from the agent working on W${from.number}:\n\n${text.trim()}`,
      )
      .catch(() => {});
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
        ? services().projectService.sessionOptions(session.projectId)
        : services().workItemSessionService.sessionOptions(session),
  };
}

/** The text on one line, cut to `most` characters. */
function clip(text: string, most: number): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > most ? `${line.slice(0, most)}…` : line;
}

/** A log event as one short line for another agent, or none if it doesn't tell much. */
function shortLine({type, data}: SessionEventRecord): string[] {
  const d = (data ?? {}) as Record<string, unknown>;
  const text = (key: string) => (typeof d[key] === 'string' ? d[key] : '');
  switch (type) {
    case 'prompt':
      return [`told: ${clip(text('text'), 300)}`];
    case 'message':
      return [`agent: ${clip(text('text'), 500)}`];
    case 'tool_call':
      return [`tool: ${clip(text('title'), 200)}`];
    case 'moved':
      return [`moved from "${text('from')}" to "${text('to')}"`];
    case 'finished':
      return [`finished: ${clip(text('outcome'), 500)}`];
    case 'check_ran':
      return [
        `check \`${text('command')}\`: ${d.exitCode === 0 ? 'passed' : d.timedOut === true ? 'timed out' : `failed with exit code ${String(d.exitCode)}`}`,
      ];
    case 'move_refused':
      return [`"${text('transition')}" refused: ${text('message')}`];
    case 'action_failed':
      return [`${text('action')} failed: ${text('message')}`];
    case 'failed':
      return [`turn failed: ${text('message')}`];
    default:
      return [];
  }
}
