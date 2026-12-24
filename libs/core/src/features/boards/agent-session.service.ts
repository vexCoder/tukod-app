import type {SessionOptions, StopReason} from '@tukod/infra-agent';
import type {
  SessionEventRecord,
  SessionRecord,
  TaskRecord,
  WorkflowAgentRecord,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import type {TaskFilesService} from '../files/task-files.service';
import {agentInstructions} from '../prompts/built-in';
import {ProjectNotFoundError} from '../projects/project.errors';
import type {ProjectService} from '../projects/project.service';
import type {
  SessionScopes,
  SessionService,
  SessionState,
} from '../sessions/session.service';
import type {SendOptions} from '../sessions/live-session';
import {
  describeTask,
  STATUS_TEXT,
  taskPlan,
  type TaskTextServices,
  testCaseText,
} from '../tasks/task.tools';
import type {TaskService} from '../tasks/task.service';
import type {TaskState} from '../tasks/task-state';
import {NoWorktreeError, TaskNotFoundError} from '../tasks/task.errors';
import {WorkItemNotFoundError} from '../tasks/work-item.errors';
import {AgentNotFoundError} from '../workflows/workflow.errors';
import type {BoardService} from './board.service';
import {NotAnAgentSessionError} from './board.errors';
import type {CodingAgentService} from '../agents/coding-agent.service';
import {columnSteps} from '../workflows/column-steps';
import type {ScratchService} from '../files/scratch.service';
import type {SentFileService} from '../files/sent-file.service';
import {agentTools} from './agent.tools';
import {fillTemplate, taskValues} from './fill-ins';
import {changedSince, type Told} from './told';

export interface AgentSessionServiceDeps extends TaskTextServices {
  projectService: ProjectService;
  taskService: TaskService;
  workItemRepository: WorkItemRepository;
  sessionService: SessionService;
  boardService: BoardService;
  taskFilesService: TaskFilesService;
  scratchService: Pick<ScratchService, 'pathOf' | 'folderOf'>;
}

/** Part of a work item's story, by event number: both ends included. */
export interface EventRange {
  from?: number;
  to?: number;
}

/** What a named agent's session works on. */
export interface AgentScope {
  task: TaskState;
  agent: WorkflowAgentRecord;
}

/** How many events of a work item's story an agent gets when it names no range. */
const STORY_EVENTS = 50;

/**
 * The sessions of a task's named agents: one each, in the task's folder,
 * kept from one message to the next. Each starts with its instructions, their
 * blocks and blanks filled, and nothing else, and runs in the mode its
 * workflow set. A message to it later says what changed since the last one,
 * of what its instructions told it.
 */
export class AgentSessionService {
  private readonly projectService: ProjectService;
  private readonly taskService: TaskService;
  private readonly workItemRepository: WorkItemRepository;
  private readonly sessionService: SessionService;
  private readonly boardService: BoardService;
  private readonly taskFilesService: TaskFilesService;
  private readonly scratchService: Pick<ScratchService, 'pathOf' | 'folderOf'>;
  private readonly textServices: TaskTextServices;

  constructor({
    projectService,
    taskService,
    workItemRepository,
    sessionService,
    boardService,
    taskFilesService,
    scratchService,
    questionService,
    milestoneService,
    goalService,
    workItemService,
    workflowService,
    testCaseService,
    labelService,
    taskLinkService,
    codeCommentService,
  }: AgentSessionServiceDeps) {
    this.projectService = projectService;
    this.taskService = taskService;
    this.workItemRepository = workItemRepository;
    this.sessionService = sessionService;
    this.boardService = boardService;
    this.taskFilesService = taskFilesService;
    this.scratchService = scratchService;
    this.textServices = {
      questionService,
      milestoneService,
      goalService,
      workItemService,
      workflowService,
      testCaseService,
      labelService,
      taskLinkService,
      codeCommentService,
    };
  }

  /**
   * The named agent's session for the task. Made the first time it's asked
   * for.
   */
  async sessionFor(
    task: Pick<TaskRecord, 'id' | 'projectId'>,
    agent: WorkflowAgentRecord,
  ): Promise<SessionState> {
    return (
      (await this.sessionService.findAgentSession(agent.id, task.id)) ??
      this.sessionService.createTaskSession({
        projectId: task.projectId,
        taskId: task.id,
        agentId: agent.id,
        agent: agent.agent,
      })
    );
  }

  /**
   * Sends the named agent a message, without waiting for its turn: how that
   * goes is in the session's log, and `turn` is how it ends. If its rules or
   * its task changed since its last message, the message says how.
   */
  async send(
    task: Pick<TaskRecord, 'id' | 'projectId'>,
    agent: WorkflowAgentRecord,
    text: string,
    options: SendOptions & {note?: string},
  ): Promise<{session: SessionState; turn: Promise<StopReason>}> {
    const session = await this.sessionFor(task, agent);
    const now = await this.toldBy(agent, await this.task(task.id));
    await this.sessionService.keepTold(session.id, now);
    // One that hasn't started yet starts with it all as it is now.
    const changed =
      session.agentSessionId === null || session.told === null
        ? null
        : changedSince(session.told, now);
    const note = [options.note, changed].filter(text => text).join('\n\n');
    const turn = this.sessionService.send(session.id, text, {
      ...options,
      ...(note !== '' && {note}),
    });
    turn.catch(() => {});
    return {session, turn};
  }

  /**
   * Ends the named agent's conversation for the task, so the next message to
   * it starts a new one. Its history stays. Does nothing if it has none.
   */
  async clearSession(
    task: Pick<TaskRecord, 'id' | 'projectId'>,
    agent: WorkflowAgentRecord,
  ): Promise<void> {
    const session = await this.sessionService.findAgentSession(
      agent.id,
      task.id,
    );
    if (session === null) return;
    await this.sessionService.clearSession(session.id);
    const story = await this.sessionService.storyOf(task);
    await this.sessionService.log(story.id, 'session_cleared', {
      agent: agent.name,
    });
  }

  /** What a named agent's session works on, as it is now. */
  async scope(session: SessionRecord): Promise<AgentScope> {
    if (session.taskId === null || session.agentId === null) {
      throw new NotAnAgentSessionError(session.id);
    }
    const task = await this.task(session.taskId);
    const board = await this.textServices.workflowService.boardOf(
      task.projectId,
    );
    const agent = board?.agents.find(a => a.id === session.agentId);
    if (!agent) throw new AgentNotFoundError(session.agentId);
    return {task, agent};
  }

  /**
   * How a named agent's session starts: in its task's folder, told its
   * instructions and nothing else, with the tools to work on its task.
   */
  async sessionOptions(session: SessionRecord): Promise<SessionOptions> {
    const {task, agent} = await this.scope(session);
    const project = await this.projectService.getProject(task.projectId);
    if (project === null) throw new ProjectNotFoundError(task.projectId);
    if (task.worktreePath === null) throw new NoWorktreeError(task.key);
    const instructions = await this.instructionsFor(agent, task);
    // Its mode, model, effort and auto-compact are the session scope's.
    return {
      cwd: task.worktreePath,
      // Its scratch folder is its to use too, without asking.
      additionalDirectories: [
        project.path,
        ...project.folders,
        await this.scratchService.folderOf(task.key),
      ],
      ...(instructions !== '' && {
        systemPrompt: {mode: 'append', text: instructions},
      }),
      tools: agentTools(
        {
          agentSessionService: this,
          boardService: this.boardService,
          sessionService: this.sessionService,
          taskService: this.taskService,
          taskFilesService: this.taskFilesService,
          textServices: this.textServices,
        },
        {sessionId: session.id, taskId: task.id, agentName: agent.name},
      ),
    };
  }

  /**
   * The agent's instructions for the task: each block as it is now, and the
   * blanks filled.
   */
  async instructionsFor(
    agent: WorkflowAgentRecord,
    task: TaskState,
  ): Promise<string> {
    const project = await this.projectService.getProject(task.projectId);
    if (project === null) throw new ProjectNotFoundError(task.projectId);
    const template = agent.instructions;
    const has = (block: string) => template.includes(`{${block}}`);
    const details =
      has('project') || has('rules')
        ? await this.projectService.describeProjectParts(project.id)
        : null;
    const board = has('tukod')
      ? await this.textServices.workflowService.boardOf(project.id)
      : null;
    return fillTemplate(template, {
      ...taskValues(project, task),
      ...(has('tukod') && {
        tukod: agentInstructions({
          agentName: agent.name,
          project,
          task: {
            key: task.key,
            title: task.title,
            folder: task.worktreePath ?? '',
            scratch: this.scratchService.pathOf(task.key),
          },
          columns: (board ? columnSteps(board) : []).map(
            ({column: {name, category}, sends, needsAllDone}) => ({
              name,
              category,
              needsAllDone,
              sends: sends.map(({agent: to, text}) => ({
                agent: to,
                text: fillTemplate(text, taskValues(project, task)),
              })),
            }),
          ),
          column:
            board?.columns.find(c => c.id === task.columnId)?.name ?? null,
        }),
      }),
      ...(details && {project: details.project, rules: details.rules}),
      ...(has('task') && {task: await describeTask(this.textServices, task)}),
    }).trim();
  }

  /** What the agent's instructions tell it of the rules and the task, as it is now. */
  private async toldBy(
    agent: WorkflowAgentRecord,
    task: TaskState,
  ): Promise<Told> {
    const has = (block: string) => agent.instructions.includes(`{${block}}`);
    const columns =
      has('tukod') || has('task')
        ? await this.textServices.workflowService.columnsOf(task.projectId)
        : [];
    const column = columns.find(c => c.id === task.columnId);
    return {
      ...(column && {column: `The task is in "${column.name}" now.`}),
      ...(has('rules') &&
        (await this.projectService.describeProjectParts(task.projectId))
          .eachRule),
      ...(has('task') && (await taskPlan(this.textServices, task))),
    };
  }

  /**
   * One of the task's work items as text for an agent: how far it is, what
   * was asked to change, its outcome and its test cases.
   */
  async describeWorkItem(taskId: string, number: number): Promise<string> {
    const task = await this.task(taskId);
    const item = await this.taskItem(task.id, number);
    const testCases = await this.textServices.testCaseService.listTestCases(
      task.id,
      item.number,
    );
    return [
      `# W${item.number} of ${task.key}`,
      `Title: ${item.title}`,
      `Description: ${item.description || 'None.'}`,
      `Status: ${STATUS_TEXT[item.status]}`,
      ...(item.request === null
        ? []
        : [`The person asked to change: ${item.request}`]),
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
   * tools they used, and what happened to it, in order across every session
   * that worked on it. Events are numbered from 1, and only those in `range`
   * are given, both ends included. With no range, the last 50; with one end,
   * 50 from it.
   */
  async getWorkItemEvents(
    taskId: string,
    number: number,
    {from, to}: EventRange = {},
  ): Promise<string> {
    const item = await this.taskItem(taskId, number);
    const events = await this.sessionService.listWorkItemEvents(item.id);
    const names = await this.authors(taskId, events);
    const titles = new Map<string, string>();
    const story = events.flatMap(event =>
      storyLine(event, titles).map(
        text =>
          `${stamp(event.createdAt)} [${names.get(event.sessionId) ?? 'tukod'}] ${text}`,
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

  /** Who each session is, by its named agent's name: "Build", or "tukod" for a story. */
  async authors(
    taskId: string,
    events: SessionEventRecord[],
  ): Promise<Map<string, string>> {
    const task = await this.task(taskId);
    const board = await this.textServices.workflowService.boardOf(
      task.projectId,
    );
    const sessions = await this.sessionService.listTaskSessions(taskId);
    const names = new Map<string, string>();
    for (const session of sessions) {
      const agent = board?.agents.find(a => a.id === session.agentId);
      names.set(session.id, agent?.name ?? 'tukod');
    }
    for (const event of events) {
      if (!names.has(event.sessionId)) names.set(event.sessionId, 'tukod');
    }
    return names;
  }

  private async task(id: string): Promise<TaskState> {
    const task = await this.taskService.getTask(id);
    if (task === null) throw new TaskNotFoundError(id);
    return task;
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
 * Each session's options: a task's named agent's, or else its project's
 * chat's, with the mode, model, effort and auto-compact the session or its
 * named agent sets, else its coding agent's defaults. `services` is asked on
 * each call, so they can depend on sessions themselves.
 */
export function sessionScopes(
  services: () => {
    projectService: ProjectService;
    agentSessionService: AgentSessionService;
    codingAgentService: CodingAgentService;
    sentFileService: SentFileService;
  },
): SessionScopes {
  return {
    async sessionOptions(session) {
      const {
        projectService,
        agentSessionService,
        codingAgentService,
        sentFileService,
      } = services();
      // A chat's own settings are its; a named agent's session's, its agent's.
      const [base, own] =
        session.taskId === null
          ? [
              await projectService.sessionOptions(
                session.projectId,
                session.id,
              ),
              session,
            ]
          : [
              await agentSessionService.sessionOptions(session),
              (await agentSessionService.scope(session)).agent,
            ];
      const {mode, model, effort, autoCompact} = own;
      return {
        ...base,
        // The files sent to it are its to read, without asking.
        additionalDirectories: [
          ...(base.additionalDirectories ?? []),
          await sentFileService.folderOf(session.taskId ?? session.id),
        ],
        ...(await codingAgentService.settingsFor(session.agent, {
          mode,
          model,
          effort,
          autoCompact,
        })),
      };
    },
  };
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
const QUIET = new Set([
  'usage',
  'settings',
  'mode',
  'setting',
  'other',
  'workflow_ran',
]);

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
      return [`said: ${text('text')}`];
    case 'thought':
      return [`thought: ${text('text')}`];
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
    case 'item_started':
      return [`${text('agent')} started on it`];
    case 'item_finished':
      return [text('outcome') ? `done: ${text('outcome')}` : 'done'];
    case 'test_marked':
      return [
        `T${String(d.number)} marked ${text('status')}${text('note') ? `: ${text('note')}` : ''}`,
      ];
    case 'question_asked':
      return [`asked Q${String(d.number)}: ${text('text')}`];
    case 'question_answered':
      return [`Q${String(d.number)} answered: ${text('answer')}`];
    default:
      return [`${type}: ${JSON.stringify(data)}`];
  }
}
