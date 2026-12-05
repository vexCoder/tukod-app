import type {PromptImage, SessionOptions} from '@tukod/infra-agent';
import type {
  ColumnRecord,
  ProjectRecord,
  SessionEventRecord,
  SessionRecord,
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
import type {PromptSource} from '../sessions/live-session';
import {
  describeTask,
  type TaskTextServices,
  testCaseText,
} from '../tasks/task.tools';
import type {TaskService, TaskState} from '../tasks/task.service';
import {NoWorktreeError, TaskNotFoundError} from '../tasks/task.errors';
import {WorkItemNotFoundError} from '../tasks/work-item.errors';
import type {WorktreeService} from '../tasks/worktree.service';
import {
  AgentNotFoundError,
  NodeNotFoundError,
} from '../workflows/workflow.errors';
import type {BoardService, BoardWorkItem} from './board.service';
import type {GraphRunner} from './graph-runner';
import {
  NoWorkItemSessionError,
  NotAnAgentSessionError,
  OwnWorkItemError,
  UnknownColumnError,
  WaitLoopError,
} from './board.errors';
import type {CodingAgentService} from '../agents/coding-agent.service';
import {agentTools} from './agent.tools';
import {fillTemplate, itemValues} from './fill-ins';

export interface AgentSessionServiceDeps extends TaskTextServices {
  projectService: ProjectService;
  taskService: TaskService;
  workItemRepository: WorkItemRepository;
  sessionService: SessionService;
  worktreeService: WorktreeService;
  boardService: BoardService;
  graphRunner: GraphRunner;
}

/** Part of a work item's story, by event number: both ends included. */
export interface EventRange {
  from?: number;
  to?: number;
}

/** What a Send tells its named agent, in the three parts the agent gets. */
export interface SendPreview {
  /**
   * What tukod tells every agent, as this one gets it. `null` without a work
   * item on a task's board to say it of.
   */
  tukod: string | null;
  /**
   * The rest of what its session starts with: the project, the task and the
   * work item, then the agent's role. Only its role without a work item.
   */
  agent: string;
  /**
   * The message as the agent gets it, the work item's blanks filled. What
   * only the event that sends it says stays a blank.
   */
  message: string;
}

/** The blocks of context a Send's message can carry. */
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
  /** The work item it's tied to; `null` for one for the whole task. */
  item: WorkItemRecord | null;
}

/** How many events of a work item's story an agent gets when it names no range. */
const STORY_EVENTS = 50;

/** How long an agent waits for another work item, at most. */
export const WAIT_MINUTES = 10;

/**
 * The sessions of a task's named agents. A named agent that keeps one per
 * work item works in that work item's own folder; one for the whole task
 * works in the combined folder. Each is told what tukod is and how its
 * folders work, then the project, the task and its work item, then its
 * role, and runs in the mode its workflow set. A work item's story, where
 * the board logs what happens to it, is a session too, one no agent works
 * in.
 */
export class AgentSessionService {
  private readonly projectService: ProjectService;
  private readonly taskService: TaskService;
  private readonly workItemRepository: WorkItemRepository;
  private readonly sessionService: SessionService;
  private readonly worktreeService: WorktreeService;
  private readonly boardService: BoardService;
  private readonly graphRunner: GraphRunner;
  private readonly textServices: TaskTextServices;
  /** The work item each work item's agent waits on now, by `task:number`. */
  private readonly waits = new Map<string, number>();

  constructor({
    projectService,
    taskService,
    workItemRepository,
    sessionService,
    worktreeService,
    boardService,
    graphRunner,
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
    this.worktreeService = worktreeService;
    this.boardService = boardService;
    this.graphRunner = graphRunner;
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
   * The named agent's session for the work item, or for the whole task,
   * as the agent keeps them. Made the first time it's asked for.
   */
  async sessionFor(
    task: TaskState,
    agent: WorkflowAgentRecord,
    item: WorkItemRecord | null,
  ): Promise<SessionState> {
    const tiedTo = agent.scope === 'item' ? item : null;
    if (agent.scope === 'item' && tiedTo === null) {
      throw new NoWorkItemSessionError(0);
    }
    return (
      (await this.sessionService.findAgentSession(
        agent.id,
        tiedTo?.id ?? null,
      )) ??
      this.sessionService.createTaskSession({
        projectId: task.projectId,
        taskId: task.id,
        agentId: agent.id,
        workItemId: tiedTo?.id ?? null,
        agent: agent.agent,
      })
    );
  }

  /**
   * Sends the named agent a message about the work item, without waiting:
   * how the turn goes is in the session's log. The turn is tagged with the
   * work item, so it shows on its page.
   */
  async send(
    task: TaskState,
    agent: WorkflowAgentRecord,
    item: WorkItemRecord | null,
    text: string,
    source: PromptSource,
    images: PromptImage[] = [],
  ): Promise<SessionState> {
    const session = await this.sessionFor(task, agent, item);
    const said = aboutItem(agent, item, text);
    this.sessionService
      .send(session.id, said, {
        source,
        workItemId: item?.id ?? null,
        ...(images.length > 0 && {images}),
      })
      .catch(() => {});
    return session;
  }

  /**
   * What a Send node tells its named agent, as the work item numbered
   * `number` on the workflow's task would get it: built the way its session
   * and the Send build them. On a saved workflow, or without a work item,
   * only the agent's role and the message as written.
   */
  async previewSend(
    workflowId: string,
    nodeId: string,
    number?: number,
  ): Promise<SendPreview> {
    const whole =
      await this.textServices.workflowService.getWorkflow(workflowId);
    const node = whole.nodes.find(n => n.id === nodeId);
    if (node?.type !== 'send') throw new NodeNotFoundError(nodeId);
    const agent = whole.agents.find(a => a.id === node.config.agentId);
    const template =
      typeof node.config.text === 'string' ? node.config.text : '';
    const taskId = whole.workflow.taskId;
    if (!agent || taskId === null || number === undefined) {
      return {
        tukod: null,
        agent: agent ? roleOf(agent) : '',
        message: template,
      };
    }
    const task = await this.task(taskId);
    const item = await this.taskItem(taskId, number);
    const project = await this.projectService.getProject(task.projectId);
    if (project === null) throw new ProjectNotFoundError(task.projectId);
    const told = await this.instructionsOf(
      project,
      task,
      agent,
      agent.scope === 'item' ? item : null,
    );
    return {
      ...told,
      message: aboutItem(
        agent,
        item,
        fillTemplate(template, {
          ...itemValues(project, task, item),
          ...(await this.contextBlocks(task, item)),
        }),
      ),
    };
  }

  /**
   * Ends the named agent's conversation for the work item, or its one for
   * the whole task, so the next Send to it starts a new one. Its history
   * stays. Does nothing if it has none.
   */
  async clearSession(
    agent: WorkflowAgentRecord,
    item: WorkItemRecord | null,
  ): Promise<void> {
    const tiedTo = agent.scope === 'item' ? item : null;
    if (agent.scope === 'item' && tiedTo === null) return;
    const session = await this.sessionService.findAgentSession(
      agent.id,
      tiedTo?.id ?? null,
    );
    if (session === null) return;
    await this.sessionService.clearSession(session.id);
    if (item !== null) {
      const story = await this.storyOf(item);
      await this.sessionService.log(
        story.id,
        'session_cleared',
        {agent: agent.name},
        item.id,
      );
    }
  }

  /**
   * The work item's story: where the board logs what happens to it, like
   * its moves and comments. Made the first time it's asked for.
   */
  async storyOf(item: WorkItemRecord): Promise<SessionState> {
    const sessions = await this.sessionService.listWorkItemSessions(item.id);
    const story = sessions.find(s => s.agentId === null);
    if (story) return story;
    const task = await this.task(item.taskId);
    return this.sessionService.createTaskSession({
      projectId: task.projectId,
      taskId: task.id,
      agentId: null,
      workItemId: item.id,
    });
  }

  /** What a named agent's session works on, as it is now. */
  async scope(session: SessionRecord): Promise<AgentScope> {
    if (session.taskId === null || session.agentId === null) {
      throw new NotAnAgentSessionError(session.id);
    }
    const task = await this.task(session.taskId);
    const board = await this.textServices.workflowService.getBoard(task.id);
    const agent = board?.agents.find(a => a.id === session.agentId);
    if (!agent) throw new AgentNotFoundError(session.agentId);
    const item =
      session.workItemId === null
        ? null
        : await this.workItemRepository.getWorkItem(session.workItemId);
    return {task, agent, item};
  }

  /**
   * How a named agent's session starts: in its work item's folder, or in
   * the combined folder for the whole task; told tukod's own instructions,
   * the project, the task and its work item, then its role; in the mode its
   * workflow set.
   */
  async sessionOptions(session: SessionRecord): Promise<SessionOptions> {
    const {task, agent, item} = await this.scope(session);
    const project = await this.projectService.getProject(task.projectId);
    if (project === null) throw new ProjectNotFoundError(task.projectId);
    const combined = task.worktreePath;
    if (combined === null) throw new NoWorktreeError(task.key);
    const folder = item?.worktreePath ?? null;
    if (agent.scope === 'item' && folder === null) {
      throw new NoWorktreeError(`W${item?.number ?? '?'} of ${task.key}`);
    }
    // Its mode, model, effort and auto-compact are the session scope's.
    return {
      cwd: folder ?? combined,
      additionalDirectories: [
        ...(folder === null ? [] : [combined]),
        project.path,
        ...project.folders,
      ],
      systemPrompt: {
        mode: 'append',
        text: await this.instructionsOf(project, task, agent, item).then(told =>
          told.agent ? `${told.tukod}\n\n${told.agent}` : told.tukod,
        ),
      },
      tools: agentTools(
        {
          agentSessionService: this,
          boardService: this.boardService,
          graphRunner: this.graphRunner,
          worktreeService: this.worktreeService,
          taskService: this.taskService,
          textServices: this.textServices,
        },
        {
          sessionId: session.id,
          taskId: task.id,
          workItemId: item?.id ?? null,
        },
      ),
    };
  }

  /**
   * What a named agent's session starts with, in two parts: what tukod tells
   * every agent, then the project, the task and its work item as they are,
   * and the agent's role.
   */
  private async instructionsOf(
    project: ProjectRecord,
    task: TaskState,
    agent: WorkflowAgentRecord,
    item: WorkItemRecord | null,
  ): Promise<{tukod: string; agent: string}> {
    const folder = item?.worktreePath ?? null;
    return {
      tukod: agentInstructions({
        agentName: agent.name,
        project,
        task: {
          key: task.key,
          title: task.title,
          combinedFolder: task.worktreePath ?? '',
        },
        item: item && folder ? {number: item.number, folder} : null,
      }),
      // The project, the task and the work item come only from what its
      // Sends say, as `{project}`, `{rules}`, `{task}` and `{item}`.
      agent: roleOf(agent),
    };
  }

  /**
   * One of the task's work items as text for an agent: where it is, what its
   * agents are doing, its outcome and its test cases.
   */
  /**
   * What a Send's `{project}`, `{rules}`, `{task}` and `{item}` blocks say:
   * each as it is now. No work item, no item block.
   */
  async contextBlocks(
    task: TaskState,
    item: WorkItemRecord | null,
  ): Promise<ContextBlocks> {
    const parts = await this.projectService.describeProjectParts(
      task.projectId,
    );
    return {
      ...parts,
      task: await describeTask(this.textServices, task),
      item: item ? await this.describeWorkItem(task.id, item.number) : '',
    };
  }

  async describeWorkItem(taskId: string, number: number): Promise<string> {
    const task = await this.task(taskId);
    const item = await this.taskItem(task.id, number);
    const columns = await this.textServices.workflowService.listBoardColumns(
      task.id,
    );
    const column = columns.find(c => c.id === item.columnId);
    const sessions = await this.sessionService.listWorkItemSessions(item.id);
    const testCases = await this.textServices.testCaseService.listTestCases(
      task.id,
      item.number,
    );
    return [
      `# W${item.number} of ${task.key}`,
      `Title: ${item.title}`,
      `Description: ${item.description || 'None.'}`,
      `Column: ${column?.name ?? 'none'}`,
      `Its agents: ${agentStatus(sessions)}`,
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
    const board = await this.textServices.workflowService.getBoard(taskId);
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

  /**
   * Tells the agents of another work item something: it goes to the named
   * agent working on it most lately, and reaches it once its turn ends.
   */
  async sendToWorkItem(
    taskId: string,
    fromNumber: number | null,
    number: number,
    text: string,
  ): Promise<void> {
    const {session, item} = await this.listener(taskId, fromNumber, number);
    this.sessionService
      .send(
        session.id,
        `A message from ${senderOf(fromNumber)}:\n\n${text.trim()}`,
        {workItemId: item.id},
      )
      .catch(() => {});
  }

  /**
   * Asks the agents of another work item something, as `sendToWorkItem`
   * tells them, and waits for the answer: what its agent says last in the
   * turn the question starts. Gives up after `waitMinutes`. Refused when the
   * other is waiting on this one already, as both would be stuck.
   */
  async askWorkItem(
    taskId: string,
    fromNumber: number | null,
    number: number,
    text: string,
    waitMinutes = WAIT_MINUTES,
  ): Promise<string> {
    const {session, item} = await this.listener(taskId, fromNumber, number);
    const question = `A message from ${senderOf(fromNumber)}, who waits for your answer:\n\n${text.trim()}\n\nWhat you say last this turn goes back to them as your answer.`;
    return this.waitingOn(taskId, fromNumber, number, async () => {
      const turn = this.sessionService
        .send(session.id, question, {workItemId: item.id})
        .then(
          stopReason => ({stopReason}),
          () => ({stopReason: null}),
        );
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<'late'>(resolve => {
        timer = setTimeout(() => resolve('late'), waitMinutes * 60_000);
      });
      const ended = await Promise.race([turn, late]);
      clearTimeout(timer);
      if (ended === 'late') {
        return `No answer from W${number} after ${waitMinutes} minutes. Its agent still gets your message; what it says will be in get_work_item_events.`;
      }
      if (ended.stopReason === null) {
        return `W${number}'s agent's turn failed before it answered.`;
      }
      if (ended.stopReason === 'cancelled') {
        return `W${number}'s agent was stopped before it answered.`;
      }
      if (ended.stopReason !== 'end_turn') {
        return `W${number}'s agent's turn ended with "${ended.stopReason}" before it answered.`;
      }
      // Its turn is from the question to the next prompt: the workflow may
      // have started another turn already.
      const events = await this.sessionService.listEvents(session.id);
      const textIn = (event: SessionEventRecord | undefined) =>
        textOf((event?.data ?? {}) as Record<string, unknown>, 'text');
      let start = -1;
      events.forEach((event, at) => {
        if (event.type === 'prompt' && textIn(event) === question) start = at;
      });
      const rest = start === -1 ? [] : events.slice(start + 1);
      const next = rest.findIndex(event => event.type === 'prompt');
      const turnEvents = next === -1 ? rest : rest.slice(0, next);
      const said = textIn(
        turnEvents.filter(event => event.type === 'message').at(-1),
      ).trim();
      return said === ''
        ? `W${number}'s agent ended its turn without an answer.`
        : `W${number}'s agent answered:\n\n${said}`;
    });
  }

  /** The named agent working on another work item most lately, to tell it something. */
  private async listener(
    taskId: string,
    fromNumber: number | null,
    number: number,
  ): Promise<{session: SessionState; item: WorkItemRecord}> {
    if (fromNumber === number) throw new OwnWorkItemError(number);
    const item = await this.taskItem(taskId, number);
    const sessions = (
      await this.sessionService.listWorkItemSessions(item.id)
    ).filter(s => s.agentId !== null);
    const session = sessions.at(-1);
    if (!session) throw new NoWorkItemSessionError(number);
    return {session, item};
  }

  /**
   * Runs `work` while the work item's agent waits on another, refusing it
   * when the other waits, maybe through others, on this one already.
   */
  private async waitingOn<T>(
    taskId: string,
    fromNumber: number | null,
    number: number,
    work: () => Promise<T>,
  ): Promise<T> {
    if (fromNumber === null) return work();
    const seen = new Set<number>();
    for (
      let at: number | undefined = number;
      at !== undefined && !seen.has(at);
      at = this.waits.get(`${taskId}:${at}`)
    ) {
      if (at === fromNumber) throw new WaitLoopError(number);
      seen.add(at);
    }
    const key = `${taskId}:${fromNumber}`;
    this.waits.set(key, number);
    try {
      return await work();
    } finally {
      this.waits.delete(key);
    }
  }

  /**
   * Waits until another work item's agents are idle; or, given a column,
   * until the work item is in it. Gives up after `waitMinutes`. Resolves
   * with where it is.
   */
  async waitForWorkItem(
    taskId: string,
    fromNumber: number | null,
    number: number,
    column?: string,
    waitMinutes = WAIT_MINUTES,
  ): Promise<string> {
    if (fromNumber === number) throw new OwnWorkItemError(number);
    const target = await this.taskItem(taskId, number);
    const columns =
      await this.textServices.workflowService.listBoardColumns(taskId);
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
    return this.waitingOn(taskId, fromNumber, number, () =>
      this.watchFor(taskId, number, target, goal, nameOf, waitMinutes),
    );
  }

  /** Watches the board until the work item is idle, or in `goal`. */
  private watchFor(
    taskId: string,
    number: number,
    target: WorkItemRecord,
    goal: ColumnRecord | null,
    nameOf: (id: string | null) => string,
    waitMinutes: number,
  ): Promise<string> {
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
        const now = last;
        settle(
          goal
            ? `W${number} is still in "${nameOf(now?.columnId ?? target.columnId)}" after ${waitMinutes} minutes.`
            : `W${number}'s agents are still ${agentStatus(now?.sessions ?? [])} after ${waitMinutes} minutes, in "${nameOf(now?.columnId ?? target.columnId)}".`,
        );
      }, waitMinutes * 60_000);
      stop = this.boardService.watchBoard(taskId, items => {
        const now = items.find(i => i.id === target.id);
        if (!now) return settle(`W${number} was removed.`);
        last = now;
        if (goal ? now.columnId === goal.id : isIdle(now)) {
          settle(
            goal
              ? `W${number} is in "${goal.name}" now.`
              : `W${number}'s agents are idle now, in "${nameOf(now.columnId)}".`,
          );
        }
      });
    });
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

/** What a work item's agents are doing, from its sessions. */
function agentStatus(sessions: SessionState[]): string {
  const agents = sessions.filter(s => s.agentId !== null);
  if (agents.length === 0) return 'none yet';
  if (agents.some(s => s.status === 'waiting')) {
    return 'waiting for the person to answer';
  }
  if (agents.some(s => s.status === 'working' || s.queued.length > 0)) {
    return 'working';
  }
  return 'idle';
}

/** None of its agents is on a turn or has one queued. */
function isIdle(item: BoardWorkItem): boolean {
  return item.sessions.every(s => s.status === 'idle' && s.queued.length === 0);
}

/** When an event happened, to the second, in UTC. */
function stamp(at: Date): string {
  return `${at.toISOString().slice(0, 19).replace('T', ' ')}Z`;
}

/** The string at `key`, or `''`. */
/** Who a message from another work item's agent says it is from. */
function senderOf(fromNumber: number | null): string {
  return fromNumber === null
    ? 'an agent working on the task'
    : `the agent working on W${fromNumber}`;
}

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
    case 'moved':
      return [
        `moved from "${text('from')}" to "${text('to')}", by ${text('by')}`,
      ];
    case 'move_refused':
      return [`a move to "${text('to')}" was refused: ${text('message')}`];
    case 'comment':
      return [`the person commented: ${text('text')}`];
    case 'session_cleared':
      return [
        `the workflow cleared ${text('agent')}'s session: its next message starts a new conversation`,
      ];
    case 'finished':
      return [`finished: ${text('outcome')}`];
    case 'turn_stuck':
      return [`got stuck: ${text('message')}`];
    case 'loop_stopped':
      return [
        `the workflow stopped a loop after ${String(d.rounds)} rounds, waiting for the person`,
      ];
    case 'question_asked':
      return [`asked Q${String(d.number)}: ${text('text')}`];
    case 'question_answered':
      return [`Q${String(d.number)} answered: ${text('answer')}`];
    case 'sent':
      return ['sent its change to the combined folder'];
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

/**
 * A message to a named agent about a work item, as it gets it: an agent of
 * the whole task is told which work item first.
 */
function aboutItem(
  agent: WorkflowAgentRecord,
  item: WorkItemRecord | null,
  text: string,
): string {
  return agent.scope === 'task' && item !== null
    ? `About W${item.number}, "${item.title}":\n\n${text}`
    : text;
}
