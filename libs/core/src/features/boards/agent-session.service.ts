import type {SessionOptions, StopReason} from '@tukod/infra-agent';
import type {
  ProjectRecord,
  SessionEventRecord,
  SessionRecord,
  TaskRecord,
  WorkflowAgentRecord,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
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
  type TaskTextServices,
  testCaseText,
} from '../tasks/task.tools';
import type {TaskService, TaskState} from '../tasks/task.service';
import {NoWorktreeError, TaskNotFoundError} from '../tasks/task.errors';
import {WorkItemNotFoundError} from '../tasks/work-item.errors';
import {
  AgentNotFoundError,
  NodeNotFoundError,
} from '../workflows/workflow.errors';
import type {BoardService} from './board.service';
import {NotAnAgentSessionError} from './board.errors';
import type {CodingAgentService} from '../agents/coding-agent.service';
import {agentTools} from './agent.tools';
import {fillTemplate, itemValues} from './fill-ins';

export interface AgentSessionServiceDeps extends TaskTextServices {
  projectService: ProjectService;
  taskService: TaskService;
  workItemRepository: WorkItemRepository;
  sessionService: SessionService;
  boardService: BoardService;
}

/** Part of a work item's story, by event number: both ends included. */
export interface EventRange {
  from?: number;
  to?: number;
}

/** What a node tells its named agent, in the three parts the agent gets. */
export interface SendPreview {
  /** What tukod tells every agent, as this one gets it. `null` without a task. */
  tukod: string | null;
  /** The rest of what its session starts with: the agent's role. */
  agent: string;
  /**
   * The message as the agent gets it, the task's blanks filled. What only
   * the event that sends it says stays a blank.
   */
  message: string;
}

/** The blocks of context a message can carry. */
export interface ContextBlocks {
  project: string;
  rules: string;
  task: string;
  item: string;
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
 * kept from one message to the next. Each is told what tukod is and how it
 * works in it, then its role, and runs in the mode its workflow set. The
 * project, the task and the work item come with what it is sent.
 */
export class AgentSessionService {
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
  }: AgentSessionServiceDeps) {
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
   * goes is in the session's log, and `turn` is how it ends.
   */
  async send(
    task: Pick<TaskRecord, 'id' | 'projectId'>,
    agent: WorkflowAgentRecord,
    text: string,
    options: SendOptions,
  ): Promise<{session: SessionState; turn: Promise<StopReason>}> {
    const session = await this.sessionFor(task, agent);
    const turn = this.sessionService.send(session.id, text, options);
    turn.catch(() => {});
    return {session, turn};
  }

  /**
   * What a Send or a Do work items tells its named agent, as the task would
   * get it now: built the way its session and the workflow build them. Do
   * work items is about its next unfinished work item. Without a task, only
   * the agent's role and the message as written.
   */
  async previewSend(
    workflowId: string,
    nodeId: string,
    taskId?: string,
  ): Promise<SendPreview> {
    const {textServices} = this;
    const whole = await textServices.workflowService.getWorkflow(workflowId);
    const node = whole.nodes.find(n => n.id === nodeId);
    if (node?.type !== 'send' && node?.type !== 'do_work_items') {
      throw new NodeNotFoundError(nodeId);
    }
    const task = taskId === undefined ? null : await this.task(taskId);
    const agentId =
      node.config.to === 'column'
        ? whole.columns.find(c => c.id === task?.columnId)?.agentId
        : node.config.agentId;
    const agent = whole.agents.find(a => a.id === agentId);
    const template =
      typeof node.config.text === 'string' ? node.config.text : '';
    if (task === null) {
      return {
        tukod: null,
        agent: agent ? roleOf(agent) : '',
        message: template,
      };
    }
    const project = await this.projectService.getProject(task.projectId);
    if (project === null) throw new ProjectNotFoundError(task.projectId);
    const items = await textServices.workItemService.listWorkItems(task.id);
    const item =
      node.type === 'do_work_items'
        ? (items.find(i => i.status !== 'done') ?? items.at(-1) ?? null)
        : null;
    return {
      tukod: agent ? toldFirst(project, task, agent) : null,
      agent: agent ? roleOf(agent) : '',
      message: fillTemplate(template, {
        ...itemValues(project, task, item),
        ...(await this.contextBlocks(task.id, item)),
      }),
    };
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
   * How a named agent's session starts: in its task's folder, told tukod's
   * own instructions and then its role, with the tools to work on its task.
   */
  async sessionOptions(session: SessionRecord): Promise<SessionOptions> {
    const {task, agent} = await this.scope(session);
    const project = await this.projectService.getProject(task.projectId);
    if (project === null) throw new ProjectNotFoundError(task.projectId);
    if (task.worktreePath === null) throw new NoWorktreeError(task.key);
    const role = roleOf(agent);
    const told = toldFirst(project, task, agent);
    // Its mode, model, effort and auto-compact are the session scope's.
    return {
      cwd: task.worktreePath,
      additionalDirectories: [project.path, ...project.folders],
      systemPrompt: {
        mode: 'append',
        text: role ? `${told}\n\n${role}` : told,
      },
      tools: agentTools(
        {
          agentSessionService: this,
          boardService: this.boardService,
          sessionService: this.sessionService,
          taskService: this.taskService,
          textServices: this.textServices,
        },
        {sessionId: session.id, taskId: task.id},
      ),
    };
  }

  /**
   * What a message's `{project}`, `{rules}`, `{task}` and `{item}` blocks
   * say: each as it is now. No work item, no item block.
   */
  async contextBlocks(
    taskId: string,
    item: WorkItemRecord | null,
  ): Promise<ContextBlocks> {
    const task = await this.task(taskId);
    const parts = await this.projectService.describeProjectParts(
      task.projectId,
    );
    return {
      ...parts,
      task: await describeTask(this.textServices, task),
      item: item ? await this.describeWorkItem(task.id, item.number) : '',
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
  },
): SessionScopes {
  return {
    async sessionOptions(session) {
      const {projectService, agentSessionService, codingAgentService} =
        services();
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
    case 'finished':
      return [`finished: ${text('outcome')}`];
    case 'item_started':
      return [`${text('agent')} started on it`];
    case 'item_finished':
      return ['done'];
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

/** The named agent's role, as its instructions end. Nothing without one. */
function roleOf(agent: WorkflowAgentRecord): string {
  return agent.instructions
    ? `## Your role as ${agent.name}\n${agent.instructions}`
    : '';
}

/** What tukod tells the named agent before anything else. */
function toldFirst(
  project: ProjectRecord,
  task: TaskState,
  agent: WorkflowAgentRecord,
): string {
  return agentInstructions({
    agentName: agent.name,
    project,
    task: {
      key: task.key,
      title: task.title,
      folder: task.worktreePath ?? '',
    },
  });
}
