import type {PromptImage, StopReason} from '@tukod/infra-agent';
import type {
  ColumnCategory,
  ColumnColor,
  ColumnRecord,
  HeldSend,
  NodePort,
  ProjectRecord,
  ProjectRepository,
  QuestionRecord,
  QuestionRepository,
  SessionEventRecord,
  SessionRecord,
  TagRecord,
  TagRepository,
  TaskRecord,
  TaskRepository,
  TestCaseRecord,
  TestCaseRepository,
  WireRecord,
  WorkflowAgentRecord,
  WorkflowNodeRecord,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import {afterEach, describe, expect, it, vi} from 'vite-plus/test';
import type {SendOptions, TurnEnd, TurnFailure} from '../sessions/live-session';
import type {
  SessionService,
  SessionState,
  TurnEndListener,
} from '../sessions/session.service';
import {TaskNotFoundError} from '../tasks/task.errors';
import type {TaskService} from '../tasks/task.service';
import type {Leftovers, WorktreeService} from '../tasks/worktree.service';
import {NODE_TYPES, type NodeType} from '../workflows/node-types';
import type {Workflow, WorkflowService} from '../workflows/workflow.service';
import type {AgentSessionService} from './agent-session.service';
import type {BoardEvents} from './board-events';
import {type EventInput, GraphRunner, type Mover} from './graph-runner';
import type {Locks} from './locks';
import type {WorkItemTurns} from './work-item-turns';

/** A prompt that waits for the turn to end. */
const NEXT = {id: 'q1', text: 'Next', images: [], at: new Date(0)};

const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};

const project: ProjectRecord = {
  id: 'p1',
  name: 'tukod',
  key: 'TUK',
  path: '/work/tukod',
  folders: [],
  baseBranch: 'dev',
  workflowId: 'board',
  ...stamped,
};

/** Another project on the same workflow, so with the same columns. */
const neighbour: ProjectRecord = {
  ...project,
  id: 'p2',
  name: 'glance',
  key: 'GLA',
  path: '/work/glance',
};

const task = (
  number: number,
  columnId: string | null,
  changes: Partial<TaskRecord> = {},
): TaskRecord => ({
  id: `t${number}`,
  projectId: 'p1',
  number,
  title: `Task ${number}`,
  goal: '',
  scope: '',
  type: 'feat',
  cancelledAt: null,
  worktreePath: `/wt/TUK-${number}`,
  approvedAt: null,
  fromBranch: 'dev',
  columnId,
  lastAgentId: null,
  sendCounts: {},
  heldSends: [],
  ...stamped,
  ...changes,
});

const column = (
  id: string,
  name: string,
  category: ColumnCategory,
  color: ColumnColor,
): ColumnRecord => ({
  id,
  workflowId: 'board',
  name,
  position: 1,
  category,
  color,
  ...stamped,
});

/** To do, In progress, Review and Done, left to right. */
const columns = [
  column('todo', 'To do', 'unstarted', 'gray'),
  column('doing', 'In progress', 'started', 'amber'),
  column('review', 'Review', 'started', 'purple'),
  column('done', 'Done', 'done', 'green'),
];

const agent = (id: string, name: string): WorkflowAgentRecord => ({
  id,
  workflowId: 'board',
  name,
  position: 1,
  agent: 'claude-code',
  mode: 'auto',
  model: null,
  effort: null,
  instructions: '',
  autoCompact: null,
  ...stamped,
});

const build = agent('build', 'Build');
const reviewer = agent('reviewer', 'Reviewer');

/** A node of the board, set as its type's defaults with `config` over them. */
const node = (
  id: string,
  type: NodeType,
  config: Record<string, unknown> = {},
): WorkflowNodeRecord => ({
  id,
  workflowId: 'board',
  kind: NODE_TYPES[type].kind,
  type,
  config: {...NODE_TYPES[type].defaults, ...config},
  x: 0,
  y: 0,
  ...stamped,
});

/** A Send node; to Build unless another agent is given. */
const send = (id: string, text: string, agentId = 'build') =>
  node(id, 'send', {agentId, text});

const wire = (
  from: string,
  to: string,
  port: NodePort = 'out',
): WireRecord => ({
  id: `${from}-${port}-${to}`,
  workflowId: 'board',
  fromNodeId: from,
  fromPort: port,
  toNodeId: to,
  ...stamped,
});

const item = (
  number: number,
  changes: Partial<WorkItemRecord> = {},
): WorkItemRecord => ({
  id: `w${number}`,
  taskId: 't1',
  number,
  title: `Item ${number}`,
  description: '',
  status: 'todo',
  request: null,
  milestoneId: null,
  goalIds: [],
  tagIds: [],
  outcome: null,
  ...stamped,
  ...changes,
});

/** A session as it is saved. With no agent and a task, it's its story. */
const record = (
  id: string,
  agentId: string | null,
  taskId: string | null = 't1',
): SessionRecord => ({
  id,
  projectId: 'p1',
  taskId,
  story: agentId === null && taskId !== null,
  agentId,
  agent: 'claude-code',
  agentSessionId: null,
  clearedAt: null,
  told: null,
  mode: null,
  model: null,
  effort: null,
  autoCompact: null,
  ...stamped,
});

const session = (
  agentId: string,
  changes: Partial<SessionState> = {},
): SessionState => ({
  ...record(`${agentId}-session`, agentId),
  status: 'idle',
  queued: [],
  ...changes,
});

/** Q1, Q2, … of the task, asked by the session long ago, about the work item. */
const question = (
  number: number,
  sessionId: string | null,
  workItemId: string | null,
  answered = false,
): QuestionRecord => ({
  id: `q${number}`,
  taskId: 't1',
  number,
  text: `Q${number}?`,
  options: [],
  multiple: false,
  chosenOptions: [],
  customAnswer: answered ? 'Yes' : null,
  answeredAt: answered ? new Date(0) : null,
  workItemId,
  sessionId,
  ...stamped,
});

const testCase = (
  workItemId: string,
  number: number,
  status: TestCaseRecord['status'],
): TestCaseRecord => ({
  id: `${workItemId}-t${number}`,
  workItemId,
  number,
  text: `T${number}`,
  expected: '',
  status,
  note: null,
  ...stamped,
});

const tag = (id: string, name: string): TagRecord => ({
  id,
  projectId: 'p1',
  name,
  ...stamped,
});

/** What a stuck or stopped Build was told. */
const held: HeldSend = {
  nodeId: 'fix',
  agentId: 'build',
  text: 'Fix it',
  event: 'task_moved',
  why: 'failed',
  message: 'it refused',
  at: '2026-12-02T10:00:00.000Z',
};

/** What it was told, held back until its question is answered. */
const waits: HeldSend = {...held, why: 'waits'};

const shot: PromptImage = {mimeType: 'image/png', data: 'iVBORw0KGgo='};

/** Lets every turn end be told, and everything it sets off settle. */
const settle = async () => {
  for (let n = 0; n < 3; n += 1) {
    await new Promise(resolve => setTimeout(resolve, 0));
  }
};

interface World {
  nodes?: WorkflowNodeRecord[];
  wires?: WireRecord[];
  columns?: ColumnRecord[];
  agents?: WorkflowAgentRecord[];
  /** TUK-12's own fields, over a task in To do. */
  task?: Partial<TaskRecord>;
  /** Tasks besides TUK-12. */
  others?: TaskRecord[];
  items?: WorkItemRecord[];
  /** The agent that turned on the work item that is active. */
  turnedOnBy?: string;
  /** What the sessions' logs say already, by session, and when it was. */
  past?: Array<readonly [string, string, unknown, Date?]>;
  /** What changed since last time, told with every message. */
  note?: string;
  sessions?: SessionState[];
  questions?: QuestionRecord[];
  testCases?: TestCaseRecord[];
  tags?: TagRecord[];
  /** The files the task's changes touch; without them they can't be read. */
  files?: string[];
  leftovers?: Leftovers;
  /** The project has no workflow. */
  noBoard?: boolean;
}

/** A prompt an agent was sent, until its turn is over. */
interface Prompt {
  text: string;
  options: SendOptions;
  startedAt: Date;
  /** The work item that is on in it. */
  itemId: string | null;
  end: (reason: StopReason) => void;
  fail: (error: Error) => void;
}

/**
 * Mocks that answer the way the real ones do: task t1, TUK-12, is on a board
 * with `columns`, Build and Reviewer, and the graph of `nodes` and `wires`.
 * Tasks, work items and questions are saved as they change. An agent sent
 * something starts a turn, or queues it while on one; the turn goes on until
 * the test ends it with `endTurn`, or something stops it. Meanwhile the agent
 * can turn a work item on, get work further, or ask something.
 */
function setup({
  nodes = [],
  wires = [],
  columns: boardColumns = columns,
  agents = [build, reviewer],
  task: taskChanges = {},
  others = [],
  items = [item(1), item(2)],
  turnedOnBy,
  past = [],
  note,
  sessions = [],
  questions = [],
  testCases = [],
  tags = [],
  files,
  leftovers = {uncommitted: [], commitsOnNoBranch: 0},
  noBoard = false,
}: World = {}) {
  let tasks = [
    {...task(12, 'todo'), id: 't1', title: 'Sessions', ...taskChanges},
    ...others,
  ];
  let savedItems = [...items];
  const asked = [...questions];
  const states = new Map(sessions.map(s => [s.id, s]));
  const events: SessionEventRecord[] = [];
  const logged: Array<[string, unknown]> = [];
  const board: Workflow = {
    workflow: {id: 'board', name: 'Board', ...stamped},
    columns: boardColumns,
    agents,
    nodes,
    wires,
  };

  const save = (
    sessionId: string,
    type: string,
    data: unknown,
    workItemId: string | null,
    createdAt = new Date(0),
  ): SessionEventRecord => {
    const saved = {
      id: `e${events.length + 1}`,
      sessionId,
      seq: events.length + 1,
      createdAt,
      type,
      data,
      workItemId,
    };
    events.push(saved);
    return saved;
  };
  for (const [id, type, data, at] of past) save(id, type, data, null, at);

  // The agents' turns.
  const turnEnds = new Set<TurnEndListener>();
  const running = new Map<string, Prompt>();
  const waiting = new Map<string, Prompt[]>();
  const telling = new Set<Promise<void>>();
  /** Who waits for the turn running now to end, by session. */
  const overs = new Map<string, Array<() => void>>();
  const change = (id: string, changes: Partial<SessionState>) => {
    const now = states.get(id);
    if (now) states.set(id, {...now, ...changes});
  };
  const showQueue = (id: string) =>
    change(id, {
      queued: (waiting.get(id) ?? []).map(({text, options}, at) => ({
        id: `q${at}`,
        text,
        images: options.images ?? [],
        at: new Date(0),
      })),
    });
  const startNext = (id: string) => {
    const next = waiting.get(id)?.shift();
    showQueue(id);
    change(id, {status: next ? 'working' : 'idle'});
    if (!next) {
      running.delete(id);
      return;
    }
    next.startedAt = new Date();
    running.set(id, next);
    const {source, cause, note, images = [], workItemId = null} = next.options;
    save(
      id,
      'prompt',
      {
        text: note === undefined ? next.text : `${next.text}\n\n${note}`,
        source,
        cause,
        note,
        ...(images.length > 0 && {images}),
      },
      workItemId,
    );
  };
  /** The agent's session gets the prompt; resolves as its turn ends. */
  const prompt = (
    id: string,
    text: string,
    options: SendOptions,
  ): Promise<StopReason> => {
    const turn = new Promise<StopReason>((end, fail) => {
      const startedAt = new Date();
      const next = {
        text,
        options,
        startedAt,
        itemId: options.workItemId ?? null,
        end,
        fail,
      };
      const queue = waiting.get(id) ?? [];
      waiting.set(
        id,
        options.whenBusy === 'interrupt' ? [next, ...queue] : [...queue, next],
      );
    });
    turn.catch(() => {});
    if (!running.has(id)) startNext(id);
    else if (options.whenBusy === 'interrupt') finish(id, 'cancelled', null);
    else showQueue(id);
    return turn;
  };
  const causeOf = ({cause, source}: SendOptions = {}) =>
    cause ?? {event: null, byPerson: source === undefined};
  /** Whoever listens is told once the session is read, after `turn` resolves. */
  const finish = (
    id: string,
    stopReason: StopReason | null,
    failure: TurnFailure | null,
  ) => {
    const turn = running.get(id);
    const state = states.get(id);
    if (!state) return;
    const workItemId = turn?.itemId ?? null;
    const told: Promise<void> = new Promise<void>(resolve =>
      setTimeout(resolve, 0),
    ).then(() => {
      telling.delete(told);
      for (const listener of turnEnds) {
        listener(record(id, state.agentId), workItemId, {
          stopReason,
          failure,
          cause: causeOf(turn?.options),
          prompt: {
            text: turn?.text ?? '',
            images: turn?.options.images ?? [],
            ...(turn?.options.source && {source: turn.options.source}),
            ...(turn?.options.cause && {cause: turn.options.cause}),
          },
          startedAt: turn?.startedAt ?? new Date(0),
        });
      }
    });
    telling.add(told);
    if (stopReason === null) save(id, 'failed', {...failure}, workItemId);
    else save(id, 'stop', {stopReason}, workItemId);
    if (stopReason === null) turn?.fail(new Error(failure?.message));
    else turn?.end(stopReason);
    startNext(id);
    for (const over of overs.get(id)?.splice(0) ?? []) over();
  };
  const sessionOf = (agentId: string): string => {
    const id = `${agentId}-session`;
    if (!states.has(id)) states.set(id, session(agentId));
    return id;
  };

  // The work item that is on, and the sessions that got work further.
  let onBy = turnedOnBy === undefined ? null : `${turnedOnBy}-session`;
  const movers = new Set<string>();
  const activeItem = (taskId: string) =>
    savedItems.find(i => i.taskId === taskId && i.status === 'active');
  const setStatus = (number: number, status: WorkItemRecord['status']) => {
    savedItems = savedItems.map(i =>
      i.taskId === 't1' && i.number === number ? {...i, status} : i,
    );
  };

  const projectRepository = {
    getProject: vi
      .fn<ProjectRepository['getProject']>()
      .mockImplementation(id =>
        Promise.resolve([project, neighbour].find(p => p.id === id) ?? null),
      ),
    listProjects: vi
      .fn<ProjectRepository['listProjects']>()
      .mockResolvedValue([neighbour, project]),
  };
  const taskRepository = {
    getTask: vi
      .fn<TaskRepository['getTask']>()
      .mockImplementation(id =>
        Promise.resolve(tasks.find(t => t.id === id) ?? null),
      ),
    getTaskByNumber: vi
      .fn<TaskRepository['getTaskByNumber']>()
      .mockImplementation((projectId, number) =>
        Promise.resolve(
          tasks.find(t => t.projectId === projectId && t.number === number) ??
            null,
        ),
      ),
    listTasksByProject: vi
      .fn<TaskRepository['listTasksByProject']>()
      .mockImplementation(projectId =>
        Promise.resolve(tasks.filter(t => t.projectId === projectId)),
      ),
    // Of every project on the workflow, as the real one says.
    listTasksByColumn: vi
      .fn<TaskRepository['listTasksByColumn']>()
      .mockImplementation(columnId =>
        Promise.resolve(tasks.filter(t => t.columnId === columnId)),
      ),
    updateTask: vi
      .fn<TaskRepository['updateTask']>()
      .mockImplementation((id, changes) => {
        const found = tasks.some(t => t.id === id);
        tasks = tasks.map(t => (t.id === id ? {...t, ...changes} : t));
        return Promise.resolve(found);
      }),
  };
  const workItemRepository = {
    listWorkItemsByTask: vi
      .fn<WorkItemRepository['listWorkItemsByTask']>()
      .mockImplementation(taskId =>
        Promise.resolve(
          savedItems
            .filter(i => i.taskId === taskId)
            .sort((a, b) => a.number - b.number),
        ),
      ),
  };
  const testCaseRepository = {
    listTestCasesByWorkItem: vi
      .fn<TestCaseRepository['listTestCasesByWorkItem']>()
      .mockImplementation(id =>
        Promise.resolve(testCases.filter(t => t.workItemId === id)),
      ),
  };
  const tagRepository = {
    getTag: vi
      .fn<TagRepository['getTag']>()
      .mockImplementation(id =>
        Promise.resolve(tags.find(t => t.id === id) ?? null),
      ),
  };
  const questionRepository = {
    listQuestionsByTask: vi
      .fn<QuestionRepository['listQuestionsByTask']>()
      .mockImplementation(taskId =>
        Promise.resolve(asked.filter(q => q.taskId === taskId)),
      ),
  };
  const taskService = {
    approveTask: vi
      .fn<TaskService['approveTask']>()
      .mockImplementation(async id => {
        tasks = tasks.map(t =>
          t.id === id ? {...t, approvedAt: new Date(0), worktreePath: null} : t,
        );
      }),
  };
  const workflowService = {
    boardOf: vi
      .fn<WorkflowService['boardOf']>()
      .mockImplementation(() => Promise.resolve(noBoard ? null : {...board})),
    columnsOf: vi
      .fn<WorkflowService['columnsOf']>()
      .mockImplementation(() => Promise.resolve(noBoard ? [] : boardColumns)),
  };
  const sessionService = {
    told: vi.fn<SessionService['told']>().mockImplementation(async () => {
      while (telling.size > 0) await Promise.all(telling);
    }),
    onTurnEnd: vi
      .fn<SessionService['onTurnEnd']>()
      .mockImplementation(listener => {
        turnEnds.add(listener);
        return () => {
          turnEnds.delete(listener);
        };
      }),
    latestEvent: vi
      .fn<SessionService['latestEvent']>()
      .mockImplementation((sessionId, types) =>
        Promise.resolve(
          events
            .filter(e => e.sessionId === sessionId && types.includes(e.type))
            .at(-1) ?? null,
        ),
      ),
    storyOf: vi.fn<SessionService['storyOf']>().mockImplementation(({id}) =>
      Promise.resolve({
        ...record(`story-${id}`, null, id),
        status: 'idle',
        queued: [],
      }),
    ),
    log: vi
      .fn<SessionService['log']>()
      .mockImplementation((sessionId, type, data, workItemId) => {
        if (sessionId === 'story-t1') logged.push([type, data]);
        return Promise.resolve(save(sessionId, type, data, workItemId ?? null));
      }),
    currentCause: vi
      .fn<SessionService['currentCause']>()
      .mockImplementation(id => {
        const turn = running.get(id);
        return turn ? causeOf(turn.options) : null;
      }),
    currentItem: vi
      .fn<SessionService['currentItem']>()
      .mockImplementation(id => running.get(id)?.itemId ?? null),
    causes: vi.fn<SessionService['causes']>().mockImplementation(id => {
      const now = running.get(id);
      return [...(now ? [now] : []), ...(waiting.get(id) ?? [])].map(p =>
        causeOf(p.options),
      );
    }),
    listTaskSessions: vi
      .fn<SessionService['listTaskSessions']>()
      .mockImplementation(id =>
        Promise.resolve([
          {...record(`story-${id}`, null, id), status: 'idle', queued: []},
          ...[...states.values()].filter(s => s.taskId === id),
        ]),
      ),
    // Drops what is queued, then ends the turn, cancelled; or `only` some.
    stop: vi
      .fn<SessionService['stop']>()
      .mockImplementation(async (id, only) => {
        const drops = ({options}: Prompt) =>
          only?.queued(causeOf(options)) ?? true;
        const queue = waiting.get(id) ?? [];
        waiting.set(
          id,
          queue.filter(p => !drops(p)),
        );
        for (const {end} of queue.filter(drops)) end('cancelled');
        if ((only?.running ?? true) && states.get(id)?.status !== 'idle') {
          finish(id, 'cancelled', null);
        }
        showQueue(id);
      }),
    // Of the turn running as it is asked: one after it isn't waited for.
    afterTurn: vi.fn<SessionService['afterTurn']>().mockImplementation(id => {
      if (!running.has(id)) return Promise.resolve();
      return new Promise(resolve => {
        overs.set(id, [...(overs.get(id) ?? []), resolve]);
      });
    }),
  };
  const agentSessionService = {
    send: vi
      .fn<AgentSessionService['send']>()
      .mockImplementation(async (_task, {id: agentId}, text, options) => {
        const id = sessionOf(agentId);
        const turn = prompt(id, text, {
          ...options,
          ...(note !== undefined && {note}),
        });
        return {session: states.get(id) as SessionState, turn};
      }),
    clearSession: vi
      .fn<AgentSessionService['clearSession']>()
      .mockResolvedValue(),
  };
  const worktreeService = {
    leftovers: vi
      .fn<WorktreeService['leftovers']>()
      .mockResolvedValue(leftovers),
    changedFiles: vi
      .fn<WorktreeService['changedFiles']>()
      .mockImplementation(() =>
        files
          ? Promise.resolve(files)
          : Promise.reject(new Error('The task is gone.')),
      ),
  };
  const workItemTurns = {
    on: vi.fn<WorkItemTurns['on']>().mockImplementation(async taskId => {
      const on = activeItem(taskId);
      return on ? {item: on, sessionId: onBy} : null;
    }),
    stop: vi
      .fn<WorkItemTurns['stop']>()
      .mockImplementation(async (taskId, sessionId) => {
        const on = activeItem(taskId);
        if (!on || (sessionId !== undefined && sessionId !== onBy)) return null;
        setStatus(on.number, 'todo');
        return on;
      }),
    tookFurther: vi
      .fn<WorkItemTurns['tookFurther']>()
      .mockImplementation(id => movers.delete(id)),
    gotFurther: vi.fn<WorkItemTurns['gotFurther']>().mockImplementation(id => {
      movers.add(id);
    }),
  };
  const boardEvents = {changed: vi.fn<BoardEvents['changed']>()};
  // One piece of work at a time per key, in the order asked for.
  const tails = new Map<string, Promise<unknown>>();
  const locks = {
    run: vi.fn<(key: string, work: () => Promise<unknown>) => Promise<unknown>>(
      (key, work) => {
        const result = (tails.get(key) ?? Promise.resolve()).then(work);
        tails.set(
          key,
          result.catch(() => {}),
        );
        return result;
      },
    ),
  };
  // GraphRunner only uses these methods, so only those are mocked.
  const runner = new GraphRunner({
    projectRepository: projectRepository as unknown as ProjectRepository,
    taskRepository: taskRepository as unknown as TaskRepository,
    workItemRepository: workItemRepository as unknown as WorkItemRepository,
    testCaseRepository: testCaseRepository as unknown as TestCaseRepository,
    tagRepository: tagRepository as unknown as TagRepository,
    questionRepository: questionRepository as unknown as QuestionRepository,
    taskService: taskService as unknown as TaskService,
    workflowService: workflowService as unknown as WorkflowService,
    sessionService: sessionService as unknown as SessionService,
    agentSessionService: agentSessionService as unknown as AgentSessionService,
    worktreeService: worktreeService as unknown as WorktreeService,
    workItemTurns: workItemTurns as unknown as WorkItemTurns,
    boardEvents: boardEvents as unknown as BoardEvents,
    locks: locks as unknown as Locks,
  });
  const taskNow = (id = 't1') => tasks.find(t => t.id === id) as TaskRecord;
  return {
    runner,
    asked,
    taskRepository,
    taskService,
    sessionService,
    agentSessionService,
    workItemTurns,
    boardEvents,
    locks,
    /** What was logged in TUK-12's story: each entry's type and what it says. */
    logged,
    /** What its story says of these types, in order. */
    story: (...types: string[]) =>
      logged.filter(([type]) => types.includes(type)),
    turnEnds,
    /** The task as it is saved now. */
    taskNow,
    /** Where each of TUK-12's work items is, in order. */
    statuses: () =>
      savedItems.filter(i => i.taskId === 't1').map(i => i.status),
    /** What agents were sent, in order. */
    sentTexts: () => agentSessionService.send.mock.calls.map(call => call[2]),
    /** Who was sent something, in order. */
    sentTo: () => agentSessionService.send.mock.calls.map(call => call[1].id),
    /** The person, or their answer, starts a turn of the agent's. */
    say: (agentId: string, text: string, options: SendOptions = {}) => {
      void prompt(sessionOf(agentId), text, options);
    },
    /** An agent turns one of TUK-12's work items on. */
    turnOn: (number: number, agentId = 'build') => {
      setStatus(number, 'active');
      onBy = sessionOf(agentId);
      const turn = running.get(onBy);
      if (turn) turn.itemId = `w${number}`;
    },
    /** The agent finishes a work item, or asks for changes. */
    gotFurther: (agentId: string) => {
      movers.add(sessionOf(agentId));
    },
    /** The agent asks something now. */
    ask: (number: number, agentId: string, workItemId: string | null) => {
      asked.push({
        ...question(number, sessionOf(agentId), workItemId),
        createdAt: new Date(),
      });
    },
    /** Ends the agent's turn, and lets what it sets off settle. */
    endTurn: async (
      agentId: string,
      stopReason: StopReason | null = 'end_turn',
      {
        failure = null,
        reply,
      }: {failure?: TurnFailure | null; reply?: string} = {},
    ) => {
      const id = sessionOf(agentId);
      if (reply !== undefined) save(id, 'message', {text: reply}, null);
      finish(id, stopReason, failure);
      await settle();
    },
  };
}

/** Moved to In progress, Build is told to do the work items. */
const DO_WORK: Required<Pick<World, 'nodes' | 'wires'>> = {
  nodes: [
    node('moved', 'task_moved'),
    node('into-doing', 'column_is', {columnIds: ['doing'], which: 'to'}),
    send('do-work', 'Do the work items'),
  ],
  wires: [wire('moved', 'into-doing'), wire('into-doing', 'do-work', 'doing')],
};

/** DO_WORK with more nodes and wires. */
const doWork = (
  nodes: WorkflowNodeRecord[] = [],
  wires: WireRecord[] = [],
): World => ({
  nodes: [...DO_WORK.nodes, ...nodes],
  wires: [...DO_WORK.wires, ...wires],
});

/** Every task made goes to `to`. */
const onCreated = (...to: WorkflowNodeRecord[]): World => ({
  nodes: [node('created', 'task_created'), ...to],
  wires: to.map(({id}) => wire('created', id)),
});

/** Every comment goes to `to`. */
const onComment = (...to: WorkflowNodeRecord[]): World => ({
  nodes: [node('commented', 'comment_added'), ...to],
  wires: to.map(({id}) => wire('commented', id)),
});

/**
 * What a condition decides for an On task moved event with `input`: the
 * board sends "yes" on its yes way out and "no" on its no one, or for
 * Which column? on In progress and on other.
 */
async function decide(
  condition: WorkflowNodeRecord,
  input: EventInput = {},
  world: World = {},
): Promise<string[]> {
  const {runner, sentTexts} = setup({
    ...world,
    nodes: [
      node('moved', 'task_moved'),
      condition,
      send('yes', 'yes'),
      send('no', 'no'),
    ],
    wires: [
      wire('moved', condition.id),
      wire(condition.id, 'yes', 'yes'),
      wire(condition.id, 'no', 'no'),
      // Which column? with In progress ticked says so by the column.
      wire(condition.id, 'yes', 'doing'),
      wire(condition.id, 'no', 'other'),
    ],
  });
  await runner.fire('t1', 'task_moved', input);
  return sentTexts();
}

afterEach(() => {
  vi.useRealTimers();
});

describe('events', () => {
  it('runs only the chains of the event that happened, each whole before the next, in the order their events were made', async () => {
    const {runner, sentTexts} = setup({
      task: {columnId: 'doing'},
      nodes: [
        node('moved-a', 'task_moved'),
        node('in-doing', 'column_is', {columnIds: ['doing'], which: 'in'}),
        send('first', 'First'),
        node('commented', 'comment_added'),
        send('comment', 'Comment'),
        node('moved-b', 'task_moved'),
        send('second', 'Second'),
      ],
      wires: [
        wire('moved-b', 'second'),
        wire('moved-a', 'in-doing'),
        wire('in-doing', 'first', 'doing'),
        wire('commented', 'comment'),
      ],
    });

    await runner.fire('t1', 'task_moved', {});

    expect(sentTexts()).toEqual(['First', 'Second']);
  });

  it.each(['task_created', 'task_moved', 'comment_added'] as const)(
    'passes the task on from %s',
    async type => {
      const {runner, sentTo} = setup({
        nodes: [node('heard', type), send('tell', 'Heard', 'reviewer')],
        wires: [wire('heard', 'tell')],
      });

      await runner.fire('t1', type, {});

      expect(sentTo()[0]).toBe('reviewer');
    },
  );

  it('runs nothing for a task that is gone, approved or cancelled, or whose project has no workflow', async () => {
    const world = onComment(send('tell', 'Heard'));
    const gone = setup(world);
    const approved = setup({...world, task: {approvedAt: new Date(0)}});
    const cancelled = setup({...world, task: {cancelledAt: new Date(0)}});
    const noBoard = setup({...world, noBoard: true});

    await gone.runner.fire('nope', 'comment_added', {});
    await approved.runner.fire('t1', 'comment_added', {});
    await cancelled.runner.fire('t1', 'comment_added', {});
    await noBoard.runner.fire('t1', 'comment_added', {});

    for (const {sentTexts, logged} of [gone, approved, cancelled, noBoard]) {
      expect(sentTexts()).toEqual([]);
      expect(logged).toEqual([]);
    }
  });

  it('keeps the way a task went in its story: the nodes it went through, in the order they ran', async () => {
    const {runner, logged, sessionService} = setup({
      nodes: [
        node('moved-a', 'task_moved'),
        node('to-doing', 'column_is', {columnIds: ['doing'], which: 'to'}),
        send('tell', 'Tell'),
        node('created', 'task_created'),
        node('moved-b', 'task_moved'),
        node('by-agent', 'moved_by', {by: 'agent'}),
        send('never', 'Never'),
      ],
      wires: [
        wire('moved-a', 'to-doing'),
        wire('to-doing', 'tell', 'doing'),
        wire('moved-b', 'by-agent'),
        wire('by-agent', 'never', 'yes'),
        wire('created', 'never'),
      ],
    });

    await runner.fire('t1', 'task_moved', {
      from: 'todo',
      to: 'doing',
      by: 'person',
    });

    expect(logged).toEqual([
      [
        'workflow_ran',
        {
          event: 'task_moved',
          nodes: ['moved-a', 'to-doing', 'tell', 'moved-b', 'by-agent'],
        },
      ],
    ]);
    expect(sessionService.log.mock.calls[0]?.[0]).toBe('story-t1');
  });

  it('leaves an event out of the way when its settings stopped it', async () => {
    const {runner, logged} = setup({
      nodes: [
        node('builds', 'session_finished', {agentId: 'build'}),
        node('anyone', 'session_finished'),
        send('tell', 'Tell', 'reviewer'),
      ],
      wires: [wire('builds', 'tell'), wire('anyone', 'tell')],
    });

    await runner.fire('t1', 'session_finished', {agentId: 'reviewer'});

    expect(logged).toEqual([
      ['workflow_ran', {event: 'session_finished', nodes: ['anyone', 'tell']}],
    ]);
  });

  it('keeps no way for an event that went through no node but events, or for a check', async () => {
    const {runner, logged, taskNow} = setup({
      task: {columnId: 'doing'},
      nodes: [
        node('commented', 'comment_added'),
        node('before', 'before_task_moved'),
        node('to-done', 'column_is', {columnIds: ['done'], which: 'to'}),
      ],
      wires: [wire('before', 'to-done')],
    });

    await runner.fire('t1', 'comment_added', {});
    await runner.checkMove(taskNow(), 'done', 'person');
    await runner.refusals(taskNow(), 'person');
    await runner.answererOf(taskNow());

    expect(logged).toEqual([]);
  });

  it('ends the chain at a node of a type tukod does not know', async () => {
    const {runner, sentTexts} = setup({
      nodes: [
        node('created', 'task_created'),
        {...node('odd', 'clear_session'), type: 'dance'},
        send('after', 'After'),
        send('beside', 'Beside', 'reviewer'),
      ],
      wires: [
        wire('created', 'odd'),
        wire('odd', 'after'),
        wire('created', 'beside'),
      ],
    });

    await runner.fire('t1', 'task_created', {});

    expect(sentTexts()).toEqual(['Beside']);
  });

  it("runs a task's events one after another, under its own lock", async () => {
    const {runner, agentSessionService, locks, sentTexts} = setup({
      others: [task(2, 'todo')],
      nodes: [node('created', 'task_created'), send('tell', '{n}')],
      wires: [wire('created', 'tell')],
    });
    let release!: () => void;
    agentSessionService.send.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          release = () =>
            resolve({session: session('build'), turn: new Promise(() => {})});
        }),
    );

    const first = runner.fire('t1', 'task_created', {values: {n: 'one'}});
    const second = runner.fire('t1', 'task_created', {values: {n: 'two'}});
    await runner.fire('t2', 'task_created', {values: {n: 'other'}});
    await settle();
    expect(sentTexts()).toEqual(['one', 'other']);
    release();
    await Promise.all([first, second]);

    expect(sentTexts()).toEqual(['one', 'other', 'two']);
    expect(locks.run.mock.calls.map(call => call[0])).toEqual([
      'graph:t1',
      'graph:t1',
      'graph:t2',
    ]);
  });
});

describe.each(['session_finished', 'session_stuck', 'question_asked'] as const)(
  '%s',
  type => {
    const world = (agentId: string | null): World => ({
      nodes: [node('heard', type, {agentId}), send('tell', 'Heard')],
      wires: [wire('heard', 'tell')],
    });

    it('passes on only what the named agent it is set to says', async () => {
      const {runner, sentTexts} = setup(world('build'));

      await runner.fire('t1', type, {agentId: 'reviewer'});
      expect(sentTexts()).toEqual([]);
      await runner.fire('t1', type, {agentId: 'build'});
      expect(sentTexts()).toEqual(['Heard']);
    });

    it('passes on what any agent says when it is set to none', async () => {
      const {runner, sentTexts} = setup(world(null));

      await runner.fire('t1', type, {agentId: 'reviewer'});

      expect(sentTexts()).toEqual(['Heard']);
    });
  },
);

describe('the wires', () => {
  it('follow a check out of its yes or its no way', async () => {
    const inDoing = node('c', 'column_is', {columnIds: ['doing'], which: 'in'});

    expect(await decide(inDoing, {}, {task: {columnId: 'doing'}})).toEqual([
      'yes',
    ]);
    expect(await decide(inDoing, {}, {task: {columnId: 'todo'}})).toEqual([
      'no',
    ]);
  });

  it('run a node two wires lead into once for each event, when either or both say yes', async () => {
    const {runner, sentTexts} = setup({
      nodes: [
        node('moved', 'task_moved'),
        node('to-done', 'column_is', {columnIds: ['done'], which: 'to'}),
        node('by-person', 'moved_by', {by: 'person'}),
        send('tell', 'Tell'),
      ],
      wires: [
        wire('moved', 'to-done'),
        wire('moved', 'by-person'),
        wire('to-done', 'tell', 'done'),
        wire('by-person', 'tell', 'yes'),
      ],
    });
    const moved = (to: string, by: Mover) =>
      runner.fire('t1', 'task_moved', {from: 'doing', to, by});

    await moved('done', 'person');
    expect(sentTexts()).toEqual(['Tell']);
    await moved('done', 'workflow');
    await moved('review', 'person');
    expect(sentTexts()).toEqual(['Tell', 'Tell', 'Tell']);
    await moved('review', 'workflow');
    expect(sentTexts()).toEqual(['Tell', 'Tell', 'Tell']);
  });

  it('run a node two events of the same type lead into once for each event', async () => {
    const {runner, sentTexts} = setup({
      nodes: [
        node('a', 'task_created'),
        node('b', 'task_created'),
        send('tell', 'Tell'),
      ],
      wires: [wire('a', 'tell'), wire('b', 'tell')],
    });

    await runner.fire('t1', 'task_created', {});
    await runner.fire('t1', 'task_created', {});

    expect(sentTexts()).toEqual(['Tell', 'Tell']);
  });

  it('go on past checks in a row only while each says yes', async () => {
    const {runner, sentTexts} = setup({
      nodes: [
        node('moved', 'task_moved'),
        node('to-done', 'column_is', {columnIds: ['done'], which: 'to'}),
        node('by-person', 'moved_by', {by: 'person'}),
        send('tell', 'Tell'),
      ],
      wires: [
        wire('moved', 'to-done'),
        wire('to-done', 'by-person', 'done'),
        wire('by-person', 'tell', 'yes'),
      ],
    });
    const moved = (to: string, by: Mover) =>
      runner.fire('t1', 'task_moved', {from: 'doing', to, by});

    await moved('done', 'workflow');
    await moved('review', 'person');
    expect(sentTexts()).toEqual([]);
    await moved('done', 'person');
    expect(sentTexts()).toEqual(['Tell']);
  });
});

describe('conditions', () => {
  it('Column is: where the task is now, even where a Move before it just put it', async () => {
    const inDoing = node('c', 'column_is', {columnIds: ['doing'], which: 'in'});

    expect(
      await decide(
        inDoing,
        {from: 'doing', to: 'done'},
        {task: {columnId: 'doing'}},
      ),
    ).toEqual(['yes']);
    expect(
      await decide(
        inDoing,
        {from: 'todo', to: 'doing'},
        {task: {columnId: 'todo'}},
      ),
    ).toEqual(['no']);
    expect(await decide(inDoing, {}, {task: {columnId: null}})).toEqual(['no']);

    const {runner, sentTexts} = setup({
      nodes: [
        node('created', 'task_created'),
        node('go', 'move', {columnId: 'doing'}),
        inDoing,
        send('yes', 'yes'),
      ],
      wires: [
        wire('created', 'go'),
        wire('go', 'c'),
        wire('c', 'yes', 'doing'),
      ],
    });
    await runner.fire('t1', 'task_created', {});
    expect(sentTexts()).toEqual(['yes']);
  });

  /** The way a switch goes: which of its ways out what comes next is on. */
  const way = async (
    type: 'column_is' | 'task_is',
    config: Record<string, unknown>,
    input: EventInput = {},
    world: World = {},
  ): Promise<string[]> => {
    const ways = [
      ...columns.map(c => c.id),
      'working',
      'waiting',
      'paused',
      'idle',
      'other',
      'yes',
      'no',
    ];
    const {runner, sentTexts} = setup({
      ...world,
      nodes: [
        node('moved', 'task_moved'),
        node('c', type, config),
        ...ways.map(port => send(`to-${port}`, port)),
      ],
      wires: [
        wire('moved', 'c'),
        ...ways.map(port => wire('c', `to-${port}`, port)),
      ],
    });
    await runner.fire('t1', 'task_moved', input);
    return sentTexts();
  };

  it('Which column: out by the column it is in, moves from or moves to, or by other when that is not ticked', async () => {
    const ticked = {columnIds: ['doing', 'review']};
    for (const [columnId, port] of [
      ['doing', 'doing'],
      ['review', 'review'],
      ['todo', 'other'],
    ] as const) {
      const at = {task: {columnId}};
      expect(await way('column_is', {...ticked, which: 'in'}, {}, at)).toEqual([
        port,
      ]);
      expect(
        await way('column_is', {...ticked, which: 'from'}, {from: columnId}),
      ).toEqual([port]);
      expect(
        await way('column_is', {...ticked, which: 'to'}, {to: columnId}),
      ).toEqual([port]);
      expect(await way('column_is', {which: 'in'}, {}, at)).toEqual(['other']);
    }
  });

  it('Which column: tells where it moves from and to apart, and goes out by other with neither', async () => {
    const all = {columnIds: ['todo', 'doing', 'review', 'done']};
    const move = {from: 'todo', to: 'doing'};
    const at = {task: {columnId: 'review'}};

    expect(await way('column_is', {...all, which: 'from'}, move, at)).toEqual([
      'todo',
    ]);
    expect(await way('column_is', {...all, which: 'to'}, move, at)).toEqual([
      'doing',
    ]);
    expect(await way('column_is', {...all, which: 'in'}, move, at)).toEqual([
      'review',
    ]);
    expect(
      await way('column_is', {...all, which: 'from'}, {from: null}, at),
    ).toEqual(['other']);
    expect(await way('column_is', {...all, which: 'to'}, {}, at)).toEqual([
      'other',
    ]);
  });

  it('Moved by: the person, the workflow or an agent', async () => {
    const movers: Mover[] = ['person', 'workflow', 'agent'];
    for (const by of movers) {
      const byThem = node('c', 'moved_by', {by});
      for (const mover of movers) {
        expect(await decide(byThem, {by: mover})).toEqual([
          mover === by ? 'yes' : 'no',
        ]);
      }
      expect(await decide(byThem, {})).toEqual(['no']);
    }
  });

  it('Agent is: which named agent the event came from', async () => {
    const isBuild = node('c', 'agent_is', {agentIds: ['build']});
    const either = node('c', 'agent_is', {agentIds: ['build', 'reviewer']});

    expect(await decide(isBuild, {agentId: 'build'})).toEqual(['yes']);
    expect(await decide(isBuild, {agentId: 'reviewer'})).toEqual(['no']);
    expect(await decide(isBuild, {})).toEqual(['no']);
    expect(await decide(either, {agentId: 'reviewer'})).toEqual(['yes']);
    expect(await decide(either, {agentId: 'ghost'})).toEqual(['no']);
    expect(await decide(node('c', 'agent_is'), {agentId: 'build'})).toEqual([
      'no',
    ]);
  });

  describe('Which status', () => {
    const states = ['working', 'waiting', 'paused', 'idle'];
    /** Which status it goes out by, with all four ticked. */
    const stateIn = (world: World, input: EventInput = {}) =>
      way('task_is', {states}, input, world);

    it('working while one of its agents is on a turn or has one queued', async () => {
      expect(
        await stateIn({sessions: [session('build', {status: 'working'})]}),
      ).toEqual(['working']);
      expect(
        await stateIn({sessions: [session('build', {queued: [NEXT]})]}),
      ).toEqual(['working']);
    });

    it('idle when its agents are doing nothing, or none has worked on it', async () => {
      expect(await stateIn({sessions: [session('build')]})).toEqual(['idle']);
      expect(await stateIn({})).toEqual(['idle']);
    });

    it('waiting while an agent waits on the person, or a question one asked is open', async () => {
      expect(
        await stateIn({
          sessions: [
            session('reviewer', {status: 'working'}),
            session('build', {status: 'waiting'}),
          ],
        }),
      ).toEqual(['waiting']);
      expect(
        await stateIn({
          sessions: [session('build')],
          questions: [question(1, 'build-session', 'w1')],
        }),
      ).toEqual(['waiting']);
      expect(
        await stateIn({
          sessions: [session('build')],
          questions: [question(1, 'build-session', 'w1', true)],
        }),
      ).toEqual(['idle']);
      // The person's own question has no agent waiting on it.
      expect(await stateIn({questions: [question(1, null, null)]})).toEqual([
        'idle',
      ]);
      expect(await stateIn({task: {heldSends: [waits]}})).toEqual(['waiting']);
    });

    it('paused while an agent stopped before it was through, unless another works or waits', async () => {
      const task = {heldSends: [held]};
      expect(await stateIn({task})).toEqual(['paused']);
      expect(
        await stateIn({
          task,
          sessions: [session('reviewer', {status: 'working'})],
        }),
      ).toEqual(['working']);
      expect(
        await stateIn({
          task,
          sessions: [session('reviewer', {status: 'waiting'})],
        }),
      ).toEqual(['waiting']);
    });

    it("is only the agent's an event came from, whatever the others do", async () => {
      const world: World = {
        task: {heldSends: [held]},
        sessions: [session('build'), session('reviewer')],
        questions: [question(1, 'reviewer-session', null)],
      };
      expect(await stateIn(world, {agentId: 'build'})).toEqual(['paused']);
      expect(await stateIn(world, {agentId: 'reviewer'})).toEqual(['waiting']);
      expect(
        await stateIn(
          {
            sessions: [
              session('build', {status: 'working'}),
              session('reviewer'),
            ],
          },
          {agentId: 'reviewer'},
        ),
      ).toEqual(['idle']);
    });

    it('goes out by other when what it is is not ticked', async () => {
      expect(await way('task_is', {states: ['idle']})).toEqual(['idle']);
      expect(
        await way(
          'task_is',
          {states: ['idle']},
          {},
          {task: {heldSends: [held]}},
        ),
      ).toEqual(['other']);
      expect(await way('task_is', {states: []})).toEqual(['other']);
    });
  });

  it('Work items done: all of them, and at least one', async () => {
    const done = node('c', 'work_items_done');
    const one = item(1, {status: 'done'});

    expect(await decide(done, {}, {items: [one]})).toEqual(['yes']);
    expect(await decide(done, {}, {items: [one, item(2)]})).toEqual(['no']);
    expect(
      await decide(done, {}, {items: [one, item(2, {status: 'active'})]}),
    ).toEqual(['no']);
    expect(await decide(done, {}, {items: []})).toEqual(['no']);
  });

  it("Test cases pass: all of its work items', or at least as many as it is set to", async () => {
    const testCases = [
      testCase('w1', 1, 'passed'),
      testCase('w1', 2, 'failed'),
      testCase('w2', 1, 'passed'),
    ];
    const all = node('c', 'test_cases_pass', {atLeast: null});
    const atLeast = (n: number) => node('c', 'test_cases_pass', {atLeast: n});

    expect(await decide(all, {}, {testCases})).toEqual(['no']);
    expect(await decide(atLeast(2), {}, {testCases})).toEqual(['yes']);
    expect(await decide(atLeast(3), {}, {testCases})).toEqual(['no']);
    expect(
      await decide(
        all,
        {},
        {testCases: testCases.map(t => ({...t, status: 'passed' as const}))},
      ),
    ).toEqual(['yes']);
  });

  it('Has tag: one of its work items has one of them, by its name, whatever its case', async () => {
    const world: World = {
      items: [item(1, {tagIds: ['ui']}), item(2, {tagIds: ['ui', 'db']})],
      tags: [tag('ui', 'UI'), tag('db', 'Database')],
    };
    const has = (...tags: string[]) => node('c', 'has_tag', {tags});

    expect(await decide(has('database'), {}, world)).toEqual(['yes']);
    expect(await decide(has(' DATABASE '), {}, world)).toEqual(['yes']);
    expect(await decide(has('auth'), {}, world)).toEqual(['no']);
    expect(await decide(has('auth', 'Database'), {}, world)).toEqual(['yes']);
    expect(await decide(has('auth', 'api'), {}, world)).toEqual(['no']);
    expect(await decide(has(), {}, world)).toEqual(['no']);
    expect(await decide(has('database'), {}, {tags: world.tags})).toEqual([
      'no',
    ]);
  });

  it('Touches files: a file its changes touch matches one of the patterns', async () => {
    const world: World = {files: ['src/db/schema.ts', 'docs/notes.md']};
    const touches = (...patterns: string[]) =>
      node('c', 'touches_files', {patterns});

    expect(await decide(touches('src/db/**'), {}, world)).toEqual(['yes']);
    expect(await decide(touches('*.md'), {}, world)).toEqual(['yes']);
    expect(await decide(touches('*.sql'), {}, world)).toEqual(['no']);
    expect(await decide(touches('src/ui/**'), {}, world)).toEqual(['no']);
    expect(await decide(touches('src/ui/**', '*.md'), {}, world)).toEqual([
      'yes',
    ]);
    expect(await decide(touches('src/ui/**', '*.sql'), {}, world)).toEqual([
      'no',
    ]);
    expect(await decide(touches(), {}, world)).toEqual(['no']);
  });

  it('Touches files: no when its changes can not be read', async () => {
    expect(
      await decide(node('c', 'touches_files', {patterns: ['**']}), {}, {}),
    ).toEqual(['no']);
  });

  describe('Column has room', () => {
    const room = node('c', 'column_has_room', {columnId: 'doing', max: 2});

    it('fewer tasks than it is set to are in the column, not counting this one, or any approved or cancelled', async () => {
      expect(
        await decide(
          room,
          {},
          {
            task: {columnId: 'doing'},
            others: [
              task(2, 'doing'),
              task(3, 'todo'),
              task(4, 'doing', {approvedAt: new Date(0)}),
              task(5, 'doing', {cancelledAt: new Date(0)}),
            ],
          },
        ),
      ).toEqual(['yes']);
      expect(
        await decide(room, {}, {others: [task(2, 'doing'), task(3, 'doing')]}),
      ).toEqual(['no']);
    });

    it("counts only its own project's tasks, though another's board has the same columns", async () => {
      expect(
        await decide(
          room,
          {},
          {
            others: [
              task(2, 'doing', {id: 'g2', projectId: 'p2'}),
              task(3, 'doing', {id: 'g3', projectId: 'p2'}),
            ],
          },
        ),
      ).toEqual(['yes']);
    });

    it('is no without a column', async () => {
      expect(await decide(node('c', 'column_has_room'))).toEqual(['no']);
    });
  });
});

describe('Send', () => {
  it("is only its message, with the task's and the move's blanks filled, and others left as they are", async () => {
    const {runner, sentTexts} = setup({
      nodes: [
        node('moved', 'task_moved'),
        send(
          'tell',
          '{task.key} "{task.title}" went from {from} to {to}, by {by}. {nope} {rules}',
        ),
      ],
      wires: [wire('moved', 'tell')],
    });

    await runner.moveTask('t1', 'doing', 'person');

    expect(sentTexts()).toEqual([
      'TUK-12 "Sessions" went from To do to In progress, by person. {nope} {rules}',
    ]);
  });

  it("fills in the event's own values, and sends it to the named agent as the workflow's", async () => {
    const {runner, agentSessionService, boardEvents} = setup({
      nodes: [
        node('asked', 'question_asked'),
        send('tell', '{agent} asked: {question}', 'reviewer'),
      ],
      wires: [wire('asked', 'tell')],
    });

    await runner.fire('t1', 'question_asked', {
      agentId: 'build',
      values: {agent: 'Build', question: 'Which name?'},
    });

    expect(agentSessionService.send.mock.calls).toEqual([
      [
        expect.objectContaining({id: 't1'}),
        reviewer,
        'Build asked: Which name?',
        {
          source: {from: 'Workflow', nodeId: 'tell'},
          cause: {event: 'question_asked', byPerson: false},
        },
      ],
    ]);
    expect(boardEvents.changed).toHaveBeenCalledWith('t1');
  });

  it("passes on a comment as the person's words, with its pictures", async () => {
    const {runner, agentSessionService} = setup(
      onComment(send('tell', 'The person said: {comment}')),
    );

    await runner.fire('t1', 'comment_added', {
      values: {comment: 'Use the keychain.'},
      images: [shot],
    });

    expect(agentSessionService.send.mock.calls).toEqual([
      [
        expect.objectContaining({id: 't1'}),
        build,
        'The person said: Use the keychain.',
        {
          source: {from: 'Workflow', nodeId: 'tell'},
          cause: {event: 'comment_added', byPerson: true},
          images: [shot],
          whenBusy: 'interrupt',
          note: '(If this tells you to stop or wait, use pause.)',
        },
      ],
    ]);
  });

  it('keeps who was told last, as the one that answers comments from then on', async () => {
    const {runner, taskNow} = setup({
      nodes: [
        node('created', 'task_created'),
        send('first', 'First', 'reviewer'),
        send('second', 'Second'),
        node('moved', 'task_moved'),
        send('third', 'Third', 'reviewer'),
      ],
      wires: [
        wire('created', 'first'),
        wire('first', 'second'),
        wire('moved', 'third'),
      ],
    });

    await runner.fire('t1', 'task_created', {});
    expect(taskNow().lastAgentId).toBe('build');
    await runner.fire('t1', 'task_moved', {});
    expect(taskNow().lastAgentId).toBe('reviewer');
  });

  it('sends nothing with no text, or to an agent the workflow lacks, and goes on all the same', async () => {
    const {runner, sentTexts, taskNow} = setup({
      nodes: [
        node('created', 'task_created'),
        send('blank', '  '),
        send('ghost', 'Boo', 'ghost'),
        node('nobody', 'send', {text: 'Hm'}),
        send('last', 'Last'),
      ],
      wires: [
        wire('created', 'blank'),
        wire('blank', 'ghost'),
        wire('ghost', 'nobody'),
        wire('nobody', 'last'),
      ],
    });

    await runner.fire('t1', 'task_created', {});

    expect(sentTexts()).toEqual(['Last']);
    expect(taskNow().sendCounts).toEqual({last: 1});
  });

  it('counts how many times each Send sent for each task', async () => {
    const {runner, taskNow} = setup({
      ...onCreated(send('a', 'A'), send('b', 'B', 'reviewer')),
      others: [task(2, 'todo')],
    });

    await runner.fire('t1', 'task_created', {});
    await runner.fire('t1', 'task_created', {});
    await runner.fire('t2', 'task_created', {});

    expect(taskNow().sendCounts).toEqual({a: 2, b: 2});
    expect(taskNow('t2').sendCounts).toEqual({a: 1, b: 1});
  });
});

describe('who answers a comment', () => {
  const answerer = async (world: World) => {
    const {runner, taskNow, sentTexts, taskRepository} = setup(world);
    const found = await runner.answererOf(taskNow());
    expect(sentTexts()).toEqual([]);
    expect(taskRepository.updateTask).not.toHaveBeenCalled();
    return found?.name ?? null;
  };

  it('is the one working on the task, or else the last one told something, or else the first of the workflow', async () => {
    const lastReviewer = {task: {lastAgentId: 'reviewer'}};

    expect(await answerer({})).toBe('Build');
    expect(await answerer(lastReviewer)).toBe('Reviewer');
    expect(
      await answerer({...lastReviewer, sessions: [session('build')]}),
    ).toBe('Reviewer');
    for (const busy of [
      {status: 'working'},
      {status: 'waiting'},
      {queued: [NEXT]},
    ] satisfies Array<Partial<SessionState>>) {
      expect(
        await answerer({...lastReviewer, sessions: [session('build', busy)]}),
      ).toBe('Build');
      expect(await answerer({sessions: [session('reviewer', busy)]})).toBe(
        'Reviewer',
      );
    }
  });

  it('is the last one told when several are working', async () => {
    const sessions = [
      session('build', {status: 'working'}),
      session('reviewer', {status: 'working'}),
    ];

    expect(await answerer({sessions, task: {lastAgentId: 'reviewer'}})).toBe(
      'Reviewer',
    );
    expect(await answerer({sessions, task: {lastAgentId: 'build'}})).toBe(
      'Build',
    );
  });

  it("is not one the workflow no longer has, or one working on another task's", async () => {
    expect(await answerer({task: {lastAgentId: 'ghost'}})).toBe('Build');
    expect(
      await answerer({
        sessions: [session('reviewer', {taskId: 't2', status: 'working'})],
      }),
    ).toBe('Build');
  });

  it('is nobody once the task is approved or cancelled, or with no workflow or no agents', async () => {
    expect(await answerer({task: {approvedAt: new Date(0)}})).toBeNull();
    expect(await answerer({task: {cancelledAt: new Date(0)}})).toBeNull();
    expect(await answerer({noBoard: true})).toBeNull();
    expect(await answerer({agents: []})).toBeNull();
  });
});

describe('a comment', () => {
  const said = {values: {comment: 'Use plural names.'}};
  const answer = 'The person commented on TUK-12: Use plural names.';
  const toYou = 'The person commented on TUK-12, to you: Use plural names.';
  /** Who was told what, in order. */
  const told = ({sentTo, sentTexts}: ReturnType<typeof setup>) =>
    sentTo().map((id, at) => [id, sentTexts()[at]]);

  it('that names nobody goes to the one that answers, with its pictures, though the workflow has nothing for comments', async () => {
    const {runner, agentSessionService, taskNow} = setup({
      task: {lastAgentId: 'reviewer'},
    });

    await runner.fire('t1', 'comment_added', {...said, images: [shot]});

    expect(agentSessionService.send.mock.calls).toEqual([
      [
        expect.objectContaining({id: 't1'}),
        reviewer,
        answer,
        {
          source: {from: 'Workflow'},
          cause: {event: 'comment_added', byPerson: true},
          images: [shot],
          whenBusy: 'interrupt',
          note: '(If this tells you to stop or wait, use pause.)',
        },
      ],
    ]);
    // It is no step of the workflow, so it counts for no loop.
    expect(taskNow().sendCounts).toEqual({});
  });

  it('goes to the ones it names instead, once each, told it is to them', async () => {
    const one = setup();
    const both = setup({task: {lastAgentId: 'reviewer'}});

    await one.runner.fire('t1', 'comment_added', {
      ...said,
      mentions: ['reviewer', 'reviewer'],
    });
    await both.runner.fire('t1', 'comment_added', {
      ...said,
      mentions: ['build', 'reviewer', 'ghost'],
    });

    expect(told(one)).toEqual([['reviewer', toYou]]);
    expect(one.taskNow().lastAgentId).toBe('reviewer');
    expect(told(both)).toEqual([
      ['build', toYou],
      ['reviewer', toYou],
    ]);
  });

  it('is not sent again to one a Send after Comment added already told, but is to the others it is for', async () => {
    const passOn = onComment(send('pass', 'Said: {comment}'));
    const unnamed = setup(passOn);
    const named = setup(passOn);

    await unnamed.runner.fire('t1', 'comment_added', said);
    await named.runner.fire('t1', 'comment_added', {
      ...said,
      mentions: ['build', 'reviewer'],
    });

    expect(told(unnamed)).toEqual([['build', 'Said: Use plural names.']]);
    expect(told(named)).toEqual([
      ['build', 'Said: Use plural names.'],
      ['reviewer', toYou],
    ]);
  });

  it('is still answered by whoever it was for as it came, when a Send only told another agent, or nobody', async () => {
    const other = setup(onComment(send('note', 'Take note', 'reviewer')));
    const nobody = setup(onComment(send('blank', ' ')));

    await other.runner.fire('t1', 'comment_added', said);
    await nobody.runner.fire('t1', 'comment_added', said);

    expect(told(other)).toEqual([
      ['reviewer', 'Take note'],
      ['build', answer],
    ]);
    expect(told(nobody)).toEqual([['build', answer]]);
  });

  it('is the only event answered on its own', async () => {
    const {runner, sentTexts} = setup();

    for (const type of ['task_created', 'task_moved'] as const) {
      await runner.fire('t1', type, said);
    }

    expect(sentTexts()).toEqual([]);
  });
});

describe('Clear session', () => {
  it("clears the named agent's session for the task before what comes after it", async () => {
    const {runner, agentSessionService, boardEvents} = setup({
      nodes: [
        node('created', 'task_created'),
        node('clear', 'clear_session', {agentId: 'reviewer'}),
        send('tell', 'Review it.', 'reviewer'),
      ],
      wires: [wire('created', 'clear'), wire('clear', 'tell')],
    });

    await runner.fire('t1', 'task_created', {});

    expect(agentSessionService.clearSession.mock.calls).toEqual([
      [expect.objectContaining({id: 't1'}), reviewer],
    ]);
    expect(
      agentSessionService.clearSession.mock.invocationCallOrder[0],
    ).toBeLessThan(
      agentSessionService.send.mock.invocationCallOrder[0] ?? Number.NaN,
    );
    expect(boardEvents.changed).toHaveBeenCalledWith('t1');
  });

  it('clears nothing without a named agent, or one the workflow lacks, and goes on all the same', async () => {
    const {runner, agentSessionService, sentTexts} = setup({
      nodes: [
        node('created', 'task_created'),
        node('clear', 'clear_session'),
        node('ghost', 'clear_session', {agentId: 'ghost'}),
        send('tell', 'Go on.'),
      ],
      wires: [
        wire('created', 'clear'),
        wire('clear', 'ghost'),
        wire('ghost', 'tell'),
      ],
    });

    await runner.fire('t1', 'task_created', {});

    expect(agentSessionService.clearSession).not.toHaveBeenCalled();
    expect(sentTexts()).toEqual(['Go on.']);
  });

  it('clears nothing while only checking a move', async () => {
    const {runner, agentSessionService, taskNow} = setup({
      nodes: [
        node('before', 'before_task_moved'),
        node('clear', 'clear_session', {agentId: 'build'}),
      ],
      wires: [wire('before', 'clear')],
    });

    expect(await runner.checkMove(taskNow(), 'done', 'person')).toBeNull();
    expect(agentSessionService.clearSession).not.toHaveBeenCalled();
  });
});

describe('loops', () => {
  const world = onCreated(send('again', 'Again: {n}'));
  const text = (n: number) => `Again: ${n}`;
  /** The event happens this many times, numbered from `from`. */
  const again = async (runner: GraphRunner, times: number, from = 1) => {
    for (let n = from; n < from + times; n += 1) {
      await runner.fire('t1', 'task_created', {values: {n: String(n)}});
    }
  };

  it("holds back a Send's sixth send for a task, says so in its story, and sends nothing", async () => {
    vi.useFakeTimers({toFake: ['Date']});
    vi.setSystemTime(new Date('2026-12-02T10:00:00.000Z'));
    const {runner, sentTexts, taskNow, logged, boardEvents} = setup(world);

    await again(runner, 6);

    expect(sentTexts()).toEqual([1, 2, 3, 4, 5].map(text));
    expect(taskNow().heldSends).toEqual([
      {
        nodeId: 'again',
        agentId: 'build',
        text: text(6),
        event: 'task_created',
        why: 'loop',
        message: 'went round 5 times on its own',
        at: '2026-12-02T10:00:00.000Z',
      },
    ]);
    expect(taskNow().sendCounts).toEqual({again: 5});
    const ran = [
      'workflow_ran',
      {event: 'task_created', nodes: ['created', 'again']},
    ];
    expect(logged).toEqual([
      ...Array.from({length: 5}, () => ran),
      ['loop_stopped', {agent: 'Build', rounds: 5}],
      ran,
    ]);
    expect(boardEvents.changed).toHaveBeenLastCalledWith('t1');
  });

  it('starts counting again once the person steps in', async () => {
    const {runner, sentTexts, taskNow, taskRepository} = setup(world);
    await again(runner, 5);

    await runner.personActed('t1');
    expect(taskRepository.updateTask).toHaveBeenLastCalledWith('t1', {
      sendCounts: {},
    });
    await again(runner, 1, 6);

    expect(sentTexts()).toHaveLength(6);
    expect(sentTexts().at(-1)).toBe(text(6));
    expect(taskNow().heldSends).toEqual([]);
    expect(taskNow().sendCounts).toEqual({again: 1});
  });

  it('has nothing to start again for a task with no counts, or one that is gone', async () => {
    const {runner, taskRepository} = setup(world);

    await runner.personActed('t1');
    await runner.personActed('nope');

    expect(taskRepository.updateTask).not.toHaveBeenCalled();
  });

  it('continue sends what was held back, counted as the first of five more', async () => {
    const {runner, sentTexts, taskNow, agentSessionService, story} =
      setup(world);
    await again(runner, 6);
    agentSessionService.send.mockClear();

    expect(await runner.continueAgent('t1', 'build')).toBeNull();

    expect(agentSessionService.send.mock.calls).toEqual([
      [
        expect.objectContaining({id: 't1'}),
        build,
        text(6),
        {
          source: {from: 'Workflow', nodeId: 'again'},
          cause: {event: 'task_created', byPerson: false},
        },
      ],
    ]);
    expect(taskNow().heldSends).toEqual([]);
    expect(taskNow().sendCounts).toEqual({again: 1});
    expect(story('kept_going')).toEqual([['kept_going', {agent: 'Build'}]]);
    await again(runner, 5, 7);
    expect(sentTexts()).toEqual([6, 7, 8, 9, 10].map(text));
    expect(taskNow().heldSends[0]?.text).toBe(text(11));
  });

  it('holds back the pictures with the text, and continue sends them', async () => {
    const {runner, taskNow, agentSessionService} = setup(world);
    await again(runner, 5);
    await runner.fire('t1', 'task_created', {
      values: {n: '6'},
      images: [shot],
    });
    expect(taskNow().heldSends[0]?.images).toEqual([shot]);
    agentSessionService.send.mockClear();

    await runner.continueAgent('t1', 'build');

    expect(agentSessionService.send.mock.calls[0]?.[3].images).toEqual([shot]);
  });
});

describe('continue', () => {
  it("tells a comment's agent again too, starting every count again", async () => {
    const {runner, agentSessionService, taskNow} = setup({
      task: {
        sendCounts: {fix: 3},
        heldSends: [
          {
            nodeId: null,
            agentId: 'reviewer',
            text: 'The person commented on TUK-12: Hm',
            event: 'comment_added',
            why: 'stopped',
            at: '2026-12-02T10:00:00.000Z',
          },
        ],
      },
    });

    expect(await runner.continueAgent('t1', 'reviewer')).toBeNull();

    expect(agentSessionService.send.mock.calls).toEqual([
      [
        expect.objectContaining({id: 't1'}),
        reviewer,
        'The person commented on TUK-12: Hm',
        {
          source: {from: 'Workflow'},
          cause: {event: 'comment_added', byPerson: true},
          whenBusy: 'interrupt',
          note: '(If this tells you to stop or wait, use pause.)',
        },
      ],
    ]);
    expect(taskNow()).toMatchObject({
      heldSends: [],
      sendCounts: {},
      lastAgentId: 'reviewer',
    });
  });

  it('does nothing for an agent with nothing held back, leaving what is for another', async () => {
    const {runner, sentTexts, taskRepository, logged} = setup({
      ...DO_WORK,
      task: {heldSends: [held]},
    });

    expect(await runner.continueAgent('t1', 'reviewer')).toBeNull();

    expect(sentTexts()).toEqual([]);
    expect(taskRepository.updateTask).not.toHaveBeenCalled();
    expect(logged).toEqual([]);
  });

  it('says so when the workflow no longer has the agent it was for', async () => {
    const {runner, sentTexts} = setup({
      task: {heldSends: [{...held, agentId: 'ghost'}]},
    });

    expect(await runner.continueAgent('t1', 'ghost')).toBe(
      'The workflow no longer has the agent it was for. Move the task instead.',
    );
    expect(sentTexts()).toEqual([]);
  });

  it('says why for a task approved or cancelled, and refuses one that is gone', async () => {
    const approved = setup({
      task: {heldSends: [held], approvedAt: new Date(0)},
    });
    const cancelled = setup({
      task: {heldSends: [held], cancelledAt: new Date(0)},
    });

    expect(await approved.runner.continueAgent('t1', 'build')).toBe(
      "It's approved, and its folder is gone.",
    );
    expect(await cancelled.runner.continueAgent('t1', 'build')).toBe(
      "It's cancelled. Restore it first.",
    );
    await expect(
      approved.runner.continueAgent('nope', 'build'),
    ).rejects.toThrow(TaskNotFoundError);
    expect(approved.sentTexts()).toEqual([]);
    expect(cancelled.sentTexts()).toEqual([]);
  });
});

describe('once questions are settled', () => {
  const waiting: World = {
    task: {columnId: 'doing', heldSends: [waits]},
  };

  it('an agent that waited on them is told the same again', async () => {
    const {runner, sentTo, sentTexts, taskNow} = setup({
      ...waiting,
      questions: [question(1, null, null, true)],
    });

    await runner.questionsSettled('t1');

    expect(sentTo()).toEqual(['build']);
    expect(sentTexts()).toEqual([held.text]);
    expect(taskNow().heldSends).toEqual([]);
  });

  it('an agent that waited goes on waiting while another is open', async () => {
    const {runner, sentTexts, taskNow} = setup({
      ...waiting,
      questions: [question(1, null, null, true), question(2, null, null)],
    });

    await runner.questionsSettled('t1');

    expect(sentTexts()).toEqual([]);
    expect(taskNow().heldSends).toEqual([waits]);
  });

  it('what got stuck or was stopped still waits for the person', async () => {
    const {runner, sentTexts, taskNow} = setup({
      task: {columnId: 'doing', heldSends: [held]},
    });

    await runner.questionsSettled('t1');

    expect(sentTexts()).toEqual([]);
    expect(taskNow().heldSends).toEqual([held]);
  });

  it('a task in a done column that waited only for them is approved', async () => {
    const {runner, asked, taskService} = setup({
      task: {columnId: 'done'},
      questions: [question(1, null, null)],
    });

    await runner.questionsSettled('t1');
    expect(taskService.approveTask).not.toHaveBeenCalled();
    asked.splice(0, 1, question(1, null, null, true));
    await runner.questionsSettled('t1');

    expect(taskService.approveTask.mock.calls).toEqual([['t1']]);
  });
});

describe('moving a task', () => {
  /** On task moved, tells Build where it came from. */
  const toldOnMove = [
    node('moved', 'task_moved'),
    send('told', 'Moved from {from} to {to} by {by}'),
  ];
  const toldWire = wire('moved', 'told');

  it('puts it in the column, logs it in its story, and then runs the On task moved chains', async () => {
    const {runner, taskNow, logged, sentTexts, boardEvents} = setup({
      nodes: toldOnMove,
      wires: [toldWire],
    });

    expect(await runner.moveTask('t1', 'doing', 'person')).toEqual({
      moved: true,
      columnId: 'doing',
      refusal: null,
    });

    expect(taskNow().columnId).toBe('doing');
    expect(logged).toEqual([
      [
        'moved',
        {
          from: 'To do',
          to: 'In progress',
          colors: {from: 'gray', to: 'amber'},
          by: 'person',
        },
      ],
      ['workflow_ran', {event: 'task_moved', nodes: ['moved', 'told']}],
    ]);
    expect(sentTexts()).toEqual(['Moved from To do to In progress by person']);
    expect(boardEvents.changed).toHaveBeenCalledWith('t1');
  });

  it('asks the Before task moved chains first, and logs and stops at a refusal', async () => {
    const {runner, taskNow, logged, sentTexts} = setup({
      task: {columnId: 'doing'},
      nodes: [
        node('before', 'before_task_moved'),
        node('to-done', 'column_is', {columnIds: ['done'], which: 'to'}),
        node('no', 'refuse', {reason: 'Tests first.'}),
        ...toldOnMove,
      ],
      wires: [
        wire('before', 'to-done'),
        wire('to-done', 'no', 'done'),
        toldWire,
      ],
    });

    expect(await runner.moveTask('t1', 'done', 'workflow')).toEqual({
      moved: false,
      columnId: 'doing',
      refusal: 'Tests first.',
    });
    expect(taskNow().columnId).toBe('doing');
    expect(logged).toEqual([
      [
        'move_refused',
        {
          from: 'In progress',
          to: 'Done',
          by: 'workflow',
          message: 'Tests first.',
        },
      ],
    ]);
    expect(sentTexts()).toEqual([]);

    expect(await runner.moveTask('t1', 'review', 'workflow')).toEqual({
      moved: true,
      columnId: 'review',
      refusal: null,
    });
    expect(sentTexts()).toEqual([
      'Moved from In progress to Review by workflow',
    ]);
  });

  it("says why it is blocked with the reason's blanks filled, and which work items are left", async () => {
    const refusal = async (reason: string, items: WorkItemRecord[]) => {
      const {runner} = setup({
        items,
        nodes: [
          node('before', 'before_task_moved'),
          node('no', 'refuse', {reason}),
        ],
        wires: [wire('before', 'no')],
      });
      return (await runner.moveTask('t1', 'done', 'person')).refusal;
    };
    const some = [
      item(1, {status: 'done'}),
      item(2, {title: 'Mobile layout'}),
      item(3, {title: 'Login', status: 'active'}),
    ];

    expect(await refusal('Finish first: {left}', some)).toBe(
      'Finish first: W2 Mobile layout, W3 Login',
    );
    expect(await refusal('Finish first: {left}', [])).toBe(
      'Finish first: its work items (it has none yet)',
    );
    expect(
      await refusal('{task.key} stays in {from}, not {to}, {by}. {nope}', some),
    ).toBe('TUK-12 stays in To do, not Done, person. {nope}');
    expect(await refusal(' ', some)).toBe('The workflow blocks it.');
  });

  it('does nothing for the column it is in, one the board lacks, or a task that is gone', async () => {
    const {runner, logged, taskRepository} = setup({
      nodes: [node('before', 'before_task_moved'), node('no', 'refuse')],
      wires: [wire('before', 'no')],
    });
    const stays = {moved: false, columnId: 'todo', refusal: null};

    expect(await runner.moveTask('t1', 'todo', 'person')).toEqual(stays);
    expect(await runner.moveTask('t1', 'nowhere', 'person')).toEqual(stays);
    expect(await runner.moveTask('nope', 'doing', 'person')).toEqual({
      ...stays,
      columnId: null,
    });
    expect(logged).toEqual([]);
    expect(taskRepository.updateTask).not.toHaveBeenCalled();
  });

  it('is refused once the task is approved or cancelled', async () => {
    const approved = setup({task: {approvedAt: new Date(0)}});
    const cancelled = setup({task: {cancelledAt: new Date(0)}});

    expect(await approved.runner.moveTask('t1', 'doing', 'person')).toEqual({
      moved: false,
      columnId: 'todo',
      refusal: "It's approved, and its folder is gone.",
    });
    expect(await cancelled.runner.moveTask('t1', 'doing', 'person')).toEqual({
      moved: false,
      columnId: 'todo',
      refusal: "It's cancelled. Restore it first.",
    });
  });

  it('back to To do stops its agent and the work item it has on, whoever moves it, and sets off nothing by it', async () => {
    for (const by of ['person', 'workflow', 'agent'] as const) {
      const {runner, turnOn, statuses, taskNow, story, sentTexts, ...mocks} =
        setup(
          doWork(
            [node('stuck', 'session_stuck'), send('help', 'Stuck', 'reviewer')],
            [wire('stuck', 'help')],
          ),
        );
      runner.listen();
      await runner.moveTask('t1', 'doing', 'person');
      turnOn(1);

      await runner.moveTask('t1', 'todo', by);
      await settle();

      expect(mocks.sessionService.stop.mock.calls).toEqual([['build-session']]);
      expect(statuses()).toEqual(['todo', 'todo']);
      expect(taskNow()).toMatchObject({columnId: 'todo', heldSends: []});
      // Stopped by the move, not by itself or by the person.
      expect(story('work_stopped', 'turn_stuck')).toEqual([]);
      expect(sentTexts()).toEqual(['Do the work items']);
    }
  });

  it('by the person stops the work going on, with a work item on or without', async () => {
    for (const on of [true, false]) {
      const {runner, turnOn, statuses, sessionService} = setup(DO_WORK);
      runner.listen();
      await runner.moveTask('t1', 'doing', 'person');
      if (on) turnOn(1);

      await runner.moveTask('t1', 'review', 'person');

      expect(sessionService.stop.mock.calls.map(([id]) => id)).toEqual([
        'build-session',
      ]);
      expect(sessionService.causes('build-session')).toEqual([]);
      expect(statuses()).toEqual(['todo', 'todo']);
    }
  });

  it('by the person lets another agent answering a comment go on while it stops the work', async () => {
    const {runner, turnOn, endTurn, sessionService, statuses, taskNow} =
      setup(DO_WORK);
    runner.listen();
    await runner.moveTask('t1', 'doing', 'person');
    turnOn(1);
    await runner.fire('t1', 'comment_added', {
      mentions: ['reviewer'],
      values: {comment: 'Hm'},
    });
    runner.moveAfterTurn('reviewer-session', {
      taskId: 't1',
      toColumnId: 'doing',
    });

    await runner.moveTask('t1', 'review', 'person');

    expect(statuses()).toEqual(['todo', 'todo']);
    expect(sessionService.causes('build-session')).toEqual([]);
    expect(sessionService.causes('reviewer-session')).toEqual([
      {event: 'comment_added', byPerson: true},
    ]);
    // What it was told to do in the comment still comes of it.
    await endTurn('reviewer');
    expect(taskNow().columnId).toBe('doing');
  });

  it('by the person stops an agent that turned a work item on in answer to a comment: that is work too', async () => {
    const {runner, turnOn, sessionService, statuses} = setup({
      task: {columnId: 'doing'},
    });
    runner.listen();
    await runner.fire('t1', 'comment_added', {values: {comment: 'Hm'}});
    turnOn(1);

    await runner.moveTask('t1', 'review', 'person');

    expect(sessionService.causes('build-session')).toEqual([]);
    expect(statuses()).toEqual(['todo', 'todo']);
  });

  it('by the person lets an agent answer a comment to its end though its work item waits on an answer, and turns that off', async () => {
    const {runner, sessionService, statuses} = setup({
      task: {columnId: 'doing'},
      items: [item(1, {status: 'active'})],
      turnedOnBy: 'build',
      questions: [question(1, 'build-session', 'w1')],
    });
    runner.listen();
    await runner.fire('t1', 'comment_added', {values: {comment: 'Hm'}});

    await runner.moveTask('t1', 'review', 'person');

    expect(sessionService.causes('build-session')).toEqual([
      {event: 'comment_added', byPerson: true},
    ]);
    expect(statuses()).toEqual(['todo']);
  });

  it('by the person stops work a comment interrupted too, which its answer went on with', async () => {
    const {runner, sessionService, taskNow, story} = setup(DO_WORK);
    runner.listen();
    await runner.moveTask('t1', 'doing', 'person');
    await runner.fire('t1', 'comment_added', {values: {comment: 'Hm'}});
    await settle();

    await runner.moveTask('t1', 'review', 'person');
    await settle();

    expect(sessionService.causes('build-session')).toEqual([]);
    expect(story('turn_stuck', 'work_stopped')).toEqual([]);
    expect(taskNow().heldSends).toEqual([]);
  });

  it('by the person drops work queued behind a comment, which is still answered', async () => {
    const {runner, endTurn, sessionService, story} = setup(DO_WORK);
    runner.listen();
    await runner.fire('t1', 'comment_added', {values: {comment: 'Hm'}});
    await runner.moveTask('t1', 'doing', 'person');

    await runner.moveTask('t1', 'review', 'person');

    expect(sessionService.causes('build-session')).toEqual([
      {event: 'comment_added', byPerson: true},
    ]);
    await endTurn('build');
    expect(sessionService.causes('build-session')).toEqual([]);
    expect(story('turn_stuck', 'work_stopped')).toEqual([]);
  });

  it('by the person turns off a work item that waits on an answer', async () => {
    const {runner, statuses} = setup({
      task: {columnId: 'doing'},
      items: [item(1, {status: 'active'})],
      turnedOnBy: 'build',
      sessions: [session('build')],
      questions: [question(1, 'build-session', 'w1')],
    });

    await runner.moveTask('t1', 'review', 'person');

    expect(statuses()).toEqual(['todo']);
  });

  it('by the workflow or an agent lets the work go on', async () => {
    for (const by of ['workflow', 'agent'] as const) {
      const {runner, turnOn, statuses, sessionService} = setup(DO_WORK);
      runner.listen();
      await runner.moveTask('t1', 'doing', 'person');
      turnOn(1);

      await runner.moveTask('t1', 'review', by);

      expect(sessionService.stop).not.toHaveBeenCalled();
      expect(statuses()).toEqual(['active', 'todo']);
    }
  });

  it('leaves an agent only answering a comment, or the person, to go on, unless it goes to a column not started', async () => {
    const comment = setup({task: {columnId: 'doing'}});
    const person = setup({task: {columnId: 'doing'}});
    await comment.runner.fire('t1', 'comment_added', {
      values: {comment: 'Hm'},
    });
    person.say('build', 'Hello');

    for (const {runner, sessionService} of [comment, person]) {
      await runner.moveTask('t1', 'review', 'person');
      expect(sessionService.stop).not.toHaveBeenCalled();
      await runner.moveTask('t1', 'todo', 'person');
      expect(sessionService.stop.mock.calls).toEqual([['build-session']]);
    }
  });

  it('lets go of what was held back, unless the workflow moved it', async () => {
    for (const [by, left] of [
      ['person', []],
      ['agent', []],
      ['workflow', [held]],
    ] as const) {
      const {runner, taskNow} = setup({task: {heldSends: [held]}});
      await runner.moveTask('t1', 'review', by);
      expect(taskNow().heldSends).toEqual(left);
    }
  });
});

describe('Move', () => {
  it('moves this task for the workflow, and then goes on', async () => {
    const {runner, taskNow, logged, sentTexts} = setup({
      nodes: [
        node('created', 'task_created'),
        node('go', 'move', {columnId: 'doing', target: 'this'}),
        send('after', 'After'),
        node('moved', 'task_moved'),
        send('told', 'Moved by {by}'),
      ],
      wires: [
        wire('created', 'go'),
        wire('go', 'after'),
        wire('moved', 'told'),
      ],
    });

    await runner.fire('t1', 'task_created', {});

    expect(taskNow().columnId).toBe('doing');
    expect(sentTexts()).toEqual(['Moved by workflow', 'After']);
    expect(logged).toEqual([
      [
        'moved',
        {
          from: 'To do',
          to: 'In progress',
          colors: {from: 'gray', to: 'amber'},
          by: 'workflow',
        },
      ],
      ['workflow_ran', {event: 'task_moved', nodes: ['moved', 'told']}],
      [
        'workflow_ran',
        {event: 'task_created', nodes: ['created', 'go', 'after']},
      ],
    ]);
  });

  const onDone = (move: Record<string, unknown>): World => ({
    task: {columnId: 'doing'},
    nodes: [
      node('moved', 'task_moved'),
      node('to-done', 'column_is', {columnIds: ['done'], which: 'to'}),
      node('next', 'move', {columnId: 'doing', ...move}),
    ],
    wires: [wire('moved', 'to-done'), wire('to-done', 'next', 'done')],
  });

  it('moves the next task waiting in the column it names, or in the first not started', async () => {
    const world = (fromColumnId: string | null): World => ({
      ...onDone({target: 'next', fromColumnId}),
      others: [
        task(1, 'review', {id: 'dropped', cancelledAt: new Date(0)}),
        task(3, 'review'),
        task(2, 'review'),
        task(5, 'todo'),
        task(4, 'todo'),
      ],
    });
    const named = setup(world('review'));
    const unset = setup(world(null));
    const places = ({taskNow}: typeof named) =>
      ['t1', 't2', 't3', 't4', 't5'].map(id => taskNow(id).columnId);

    for (const {runner} of [named, unset]) {
      await runner.moveTask('t1', 'done', 'person');
      await runner.settle();
    }

    // t1 itself went to Done.
    expect(places(named)).toEqual(['done', 'doing', 'review', 'todo', 'todo']);
    expect(places(unset)).toEqual([
      'done',
      'review',
      'review',
      'doing',
      'todo',
    ]);
  });

  it("moves the next of its own project's tasks, though another's board has the same columns", async () => {
    const {runner, taskNow} = setup({
      ...onDone({target: 'next'}),
      others: [task(3, 'todo', {id: 'g3', projectId: 'p2'}), task(4, 'todo')],
    });

    await runner.moveTask('t1', 'done', 'person');
    await runner.settle();

    expect(taskNow('g3').columnId).toBe('todo');
    expect(taskNow('t4').columnId).toBe('doing');
  });

  it("moves one of the project's tasks by its number, itself too", async () => {
    const world = (number: number | null): World => ({
      nodes: [
        node('created', 'task_created'),
        node('go', 'move', {columnId: 'review', target: 'number', number}),
      ],
      wires: [wire('created', 'go')],
      others: [task(3, 'todo', {id: 'g3', projectId: 'p2'}), task(3, 'todo')],
    });
    const places = async (number: number | null) => {
      const {runner, taskNow} = setup(world(number));
      await runner.fire('t1', 'task_created', {});
      await runner.settle();
      return ['t1', 't3', 'g3'].map(id => taskNow(id).columnId);
    };

    expect(await places(3)).toEqual(['todo', 'review', 'todo']);
    expect(await places(12)).toEqual(['review', 'todo', 'todo']);
    expect(await places(9)).toEqual(['todo', 'todo', 'todo']);
    expect(await places(null)).toEqual(['todo', 'todo', 'todo']);
  });

  it('moves nothing with no column to go to', async () => {
    const {runner, taskRepository} = setup({
      nodes: [node('created', 'task_created'), node('go', 'move')],
      wires: [wire('created', 'go')],
    });

    await runner.fire('t1', 'task_created', {});

    expect(taskRepository.updateTask).not.toHaveBeenCalled();
  });

  it("logs another task's move in that task's own story, as the workflow's", async () => {
    const {runner, story, sessionService} = setup({
      ...onDone({target: 'next'}),
      others: [task(2, 'todo')],
    });

    await runner.moveTask('t1', 'done', 'person');
    await runner.settle();

    expect(story('moved')).toEqual([
      ['moved', expect.objectContaining({to: 'Done', by: 'person'})],
    ]);
    expect(sessionService.log).toHaveBeenCalledWith(
      'story-t2',
      'moved',
      expect.objectContaining({to: 'In progress', by: 'workflow'}),
      null,
    );
  });

  it('lets two tasks move each other without waiting on each other for ever', async () => {
    const {runner, taskNow, locks} = setup({
      others: [task(2, 'todo')],
      nodes: [
        node('created', 'task_created'),
        node('twelve', 'move', {
          columnId: 'review',
          target: 'number',
          number: 12,
        }),
        node('two', 'move', {columnId: 'review', target: 'number', number: 2}),
      ],
      wires: [wire('created', 'twelve'), wire('created', 'two')],
    });

    await Promise.all([
      runner.fire('t1', 'task_created', {}),
      runner.fire('t2', 'task_created', {}),
    ]);
    await runner.settle();

    expect(taskNow('t1').columnId).toBe('review');
    expect(taskNow('t2').columnId).toBe('review');
    expect(new Set(locks.run.mock.calls.map(([key]) => key))).toEqual(
      new Set(['graph:t1', 'graph:t2']),
    );
  });

  it('stops moves that set each other off after twenty, one inside another', async () => {
    const {runner, story} = setup({
      columns: columns.slice(0, 3),
      nodes: [
        node('moved', 'task_moved'),
        node('to-doing', 'column_is', {columnIds: ['doing'], which: 'to'}),
        node('away', 'move', {columnId: 'review'}),
        node('back', 'move', {columnId: 'doing'}),
      ],
      wires: [
        wire('moved', 'to-doing'),
        wire('to-doing', 'away', 'doing'),
        wire('to-doing', 'back', 'other'),
      ],
    });

    await runner.moveTask('t1', 'doing', 'person');

    // The person's, and the twenty it set off.
    expect(story('moved')).toHaveLength(21);
  });
});

describe('checks', () => {
  /**
   * Before task moved refuses Done; it also has a Send and a Move wired to
   * it, which must never run.
   */
  const world: World = {
    task: {columnId: 'doing'},
    nodes: [
      node('before', 'before_task_moved'),
      node('to-done', 'column_is', {columnIds: ['done'], which: 'to'}),
      node('no', 'refuse', {reason: 'Not yet.'}),
      send('tell', 'Never'),
      node('away', 'move', {columnId: 'review', target: 'this'}),
    ],
    wires: [
      wire('before', 'to-done'),
      wire('to-done', 'no', 'done'),
      wire('before', 'tell'),
      wire('before', 'away'),
    ],
  };

  it('say why a move would be refused without changing anything', async () => {
    const {runner, logged, taskNow, taskRepository, agentSessionService} =
      setup(world);

    expect(await runner.checkMove(taskNow(), 'done', 'person')).toBe(
      'Not yet.',
    );
    expect(await runner.checkMove(taskNow(), 'todo', 'person')).toBeNull();
    expect(logged).toEqual([]);
    expect(taskRepository.updateTask).not.toHaveBeenCalled();
    expect(agentSessionService.send).not.toHaveBeenCalled();
  });

  it('know who would move it', async () => {
    const {runner, taskNow} = setup({
      nodes: [
        node('before', 'before_task_moved'),
        node('by-agent', 'moved_by', {by: 'agent'}),
        node('no', 'refuse', {reason: 'Only the person.'}),
      ],
      wires: [wire('before', 'by-agent'), wire('by-agent', 'no', 'yes')],
    });

    expect(await runner.checkMove(taskNow(), 'done', 'agent')).toBe(
      'Only the person.',
    );
    expect(await runner.checkMove(taskNow(), 'done', 'person')).toBeNull();
  });

  it("say which of the board's columns would refuse the task, none for its own", async () => {
    const {runner, taskNow} = setup({
      ...world,
      nodes: [
        ...(world.nodes ?? []),
        node('to-doing', 'column_is', {columnIds: ['doing'], which: 'to'}),
      ],
      wires: [
        ...(world.wires ?? []),
        wire('before', 'to-doing'),
        wire('to-doing', 'no', 'doing'),
      ],
    });

    expect(await runner.refusals(taskNow(), 'person')).toEqual({
      todo: null,
      doing: null,
      review: null,
      done: 'Not yet.',
    });
  });

  it('say every other column would refuse a task that is closed', async () => {
    const {runner, taskNow} = setup({task: {approvedAt: new Date(0)}});
    const gone = "It's approved, and its folder is gone.";

    expect(await runner.refusals(taskNow(), 'person')).toEqual({
      todo: null,
      doing: gone,
      review: gone,
      done: gone,
    });
  });

  it('refuse nothing without a workflow', async () => {
    const {runner, taskNow} = setup({noBoard: true});

    expect(await runner.checkMove(taskNow(), 'done', 'person')).toBeNull();
    expect(await runner.refusals(taskNow(), 'person')).toEqual({});
  });

  it('never run a Send or a Move after Before task moved, even for a real move', async () => {
    const {runner, taskNow, agentSessionService} = setup(world);

    await runner.moveTask('t1', 'todo', 'person');

    expect(taskNow().columnId).toBe('todo');
    expect(agentSessionService.send).not.toHaveBeenCalled();
  });
});

describe('having work gone on with', () => {
  const stays = (columnId: string | null) => ({
    moved: false,
    columnId,
    refusal: null,
  });

  it('moves the task to the column its work is done in, as the person', async () => {
    for (const columnId of ['review', 'done']) {
      const {runner, sentTexts, story} = setup({...DO_WORK, task: {columnId}});

      expect(await runner.startWork('t1')).toEqual({
        moved: true,
        columnId: 'doing',
        refusal: null,
      });
      expect(story('moved')).toEqual([
        ['moved', expect.objectContaining({to: 'In progress', by: 'person'})],
      ]);
      expect(sentTexts()).toEqual(['Do the work items']);
    }
  });

  it('leaves a task that has not started where it is, telling nobody', async () => {
    const {runner, sentTexts, logged} = setup(DO_WORK);

    expect(await runner.startWork('t1')).toEqual(stays('todo'));
    expect(sentTexts()).toEqual([]);
    expect(logged).toEqual([]);
  });

  it('tells its agent again when it is there already, letting go of what was held back', async () => {
    const {runner, sentTexts, story, taskNow} = setup({
      ...DO_WORK,
      task: {columnId: 'doing', heldSends: [held]},
      sessions: [session('build')],
    });

    expect(await runner.startWork('t1')).toEqual(stays('doing'));
    expect(sentTexts()).toEqual(['Do the work items']);
    expect(story('moved')).toEqual([]);
    expect(taskNow().heldSends).toEqual([]);
  });

  it('leaves an agent that is at it there to go on', async () => {
    const {runner, sentTexts, sessionService} = setup(DO_WORK);
    await runner.moveTask('t1', 'doing', 'person');

    expect(await runner.startWork('t1')).toEqual(stays('doing'));
    expect(sentTexts()).toEqual(['Do the work items']);
    expect(sessionService.stop).not.toHaveBeenCalled();
  });

  it('tells its agent when agents there are only answering comments', async () => {
    const {runner, endTurn, sentTexts, sessionService} = setup({
      ...DO_WORK,
      task: {columnId: 'doing'},
    });
    runner.listen();
    await runner.fire('t1', 'comment_added', {values: {comment: 'Hm'}});

    expect(await runner.startWork('t1')).toEqual(stays('doing'));

    expect(sentTexts().slice(1)).toEqual(['Do the work items']);
    // Once: it is queued now, so it is at it.
    await runner.startWork('t1');
    expect(sentTexts()).toHaveLength(2);
    await endTurn('build');
    expect(sessionService.currentCause('build-session')?.event).toBe(
      'task_moved',
    );
  });

  it('says why for a task approved or cancelled, wherever it is, keeping it as it is', async () => {
    for (const columnId of ['todo', 'doing', 'review']) {
      for (const [closed, refusal] of [
        [{approvedAt: new Date(0)}, "It's approved, and its folder is gone."],
        [{cancelledAt: new Date(0)}, "It's cancelled. Restore it first."],
      ] as const) {
        const {runner, sentTexts, taskRepository} = setup({
          ...DO_WORK,
          task: {columnId, ...closed},
        });

        expect(await runner.startWork('t1')).toEqual({
          ...stays(columnId),
          refusal,
        });
        expect(sentTexts()).toEqual([]);
        expect(taskRepository.updateTask).not.toHaveBeenCalled();
      }
    }
  });

  it('says why when no column has an agent told to do its work, or the move is blocked', async () => {
    const nowhere = setup({task: {columnId: 'review'}});
    const blocked = setup({
      ...doWork(
        [
          node('before', 'before_task_moved'),
          node('no', 'refuse', {reason: 'Not now.'}),
        ],
        [wire('before', 'no')],
      ),
      task: {columnId: 'review'},
    });

    expect(await nowhere.runner.startWork('t1')).toEqual({
      ...stays('review'),
      refusal: 'No column of the workflow has an agent told to do its work.',
    });
    expect(await blocked.runner.startWork('t1')).toEqual({
      ...stays('review'),
      refusal: 'Not now.',
    });
    expect(blocked.sentTexts()).toEqual([]);
  });

  it('does nothing without a workflow, and refuses a task that is gone', async () => {
    const {runner} = setup({noBoard: true, task: {columnId: null}});

    expect(await runner.startWork('t1')).toEqual(stays(null));
    await expect(runner.startWork('nope')).rejects.toThrow(TaskNotFoundError);
  });
});

describe('turns', () => {
  /** Reviewer hears how agents' turns end. */
  const world: World = {
    nodes: [
      node('created', 'task_created'),
      send('go', 'Go'),
      node('finished', 'session_finished', {agentId: 'build'}),
      send('done', 'Finished: {reply} | {agent}', 'reviewer'),
      node('stuck', 'session_stuck'),
      send('help', 'Stuck: {reason} | {agent}', 'reviewer'),
    ],
    wires: [
      wire('created', 'go'),
      wire('finished', 'done'),
      wire('stuck', 'help'),
    ],
  };
  const exited: TurnFailure = {
    reason: 'agent_exited',
    message: 'The agent exited.',
  };
  const states = ['working', 'waiting', 'paused', 'idle'];
  const comment = {values: {comment: 'Hm'}};
  const commented = 'The person commented on TUK-12: Hm';

  it('one that did what a Send said sets off On agent finished, with its last message as the reply', async () => {
    const {runner, endTurn, sentTo, sentTexts, sessionService} = setup(world);
    runner.listen();
    await runner.fire('t1', 'task_created', {});

    await endTurn('build', 'end_turn', {reply: 'All done.'});

    expect(sessionService.latestEvent).toHaveBeenCalledWith('build-session', [
      'message',
    ]);
    expect(sentTo()).toEqual(['build', 'reviewer']);
    expect(sentTexts()[1]).toBe('Finished: All done. | Build');
  });

  it("one counts as idle though its agent is on the person's own message next", async () => {
    const {runner, say, endTurn, sentTexts} = setup({
      ...world,
      nodes: [...(world.nodes ?? []), node('is', 'task_is', {states})],
      wires: [
        wire('created', 'go'),
        wire('finished', 'is'),
        wire('is', 'done', 'idle'),
      ],
    });
    runner.listen();
    await runner.fire('t1', 'task_created', {});
    say('build', 'Hello');

    await endTurn('build', 'end_turn', {reply: 'All done.'});

    expect(sentTexts()).toEqual(['Go', 'Finished: All done. | Build']);
  });

  it("one that only answered a comment, or the person's own message, does not", async () => {
    const {runner, endTurn, say, sentTexts} = setup(world);
    runner.listen();

    await runner.fire('t1', 'comment_added', comment);
    await endTurn('build');
    say('build', 'Hello');
    await endTurn('build');

    expect(sentTexts()).toEqual([commented]);
  });

  it('one that only answered a comment while its agent waits on an answer does not count later either', async () => {
    const {runner, asked, endTurn, sentTexts} = setup({
      ...world,
      questions: [question(1, 'build-session', null)],
    });
    runner.listen();
    await runner.fire('t1', 'comment_added', comment);
    await endTurn('build');

    asked.splice(0, 1, question(1, 'build-session', null, true));
    await runner.fire('t1', 'comment_added', comment);
    await endTurn('build');

    expect(sentTexts()).toEqual([commented, commented]);
  });

  it('one that got work further in answer to a comment does, that once', async () => {
    const {runner, endTurn, gotFurther, sentTexts} = setup(world);
    runner.listen();

    await runner.fire('t1', 'comment_added', comment);
    gotFurther('build');
    await endTurn('build', 'end_turn', {reply: 'Did it.'});
    expect(sentTexts()).toEqual([commented, 'Finished: Did it. | Build']);
    await endTurn('reviewer');

    await runner.fire('t1', 'comment_added', {
      ...comment,
      mentions: ['build'],
    });
    await endTurn('build');
    expect(sentTexts()).toHaveLength(3);
  });

  it('one that got work further in answer to a comment and moved the task does not, unless the move was blocked', async () => {
    const sent = async (more: World) => {
      const {runner, endTurn, gotFurther, sentTexts} = setup({
        ...world,
        nodes: [...(world.nodes ?? []), ...(more.nodes ?? [])],
        wires: [...(world.wires ?? []), ...(more.wires ?? [])],
      });
      runner.listen();
      await runner.fire('t1', 'comment_added', comment);
      gotFurther('build');
      runner.moveAfterTurn('build-session', {
        taskId: 't1',
        toColumnId: 'doing',
      });
      await endTurn('build', 'end_turn', {reply: 'Moved it.'});
      return sentTexts();
    };

    expect(await sent({})).toEqual([commented]);
    expect(
      await sent({
        nodes: [node('before', 'before_task_moved'), node('no', 'refuse')],
        wires: [wire('before', 'no')],
      }),
    ).toEqual([commented, 'Finished: Moved it. | Build']);
  });

  it('one its agent asked something in sets off On agent finished as waiting, and holds nothing back: it goes on once that is answered', async () => {
    const {runner, ask, endTurn, sentTexts, taskNow, turnOn, statuses} = setup({
      ...world,
      nodes: [...(world.nodes ?? []), node('is', 'task_is', {states})],
      wires: [
        wire('created', 'go'),
        wire('finished', 'is'),
        wire('is', 'done', 'waiting'),
      ],
    });
    runner.listen();
    await runner.fire('t1', 'task_created', {});
    turnOn(1);

    ask(1, 'build', 'w1');
    await endTurn('build');

    expect(sentTexts()).toEqual(['Go', 'Finished:  | Build']);
    expect(taskNow().heldSends).toEqual([]);
    expect(statuses()).toEqual(['active', 'todo']);
  });

  it('one that got work further in answer to a comment and asked something counts once it goes on and is through', async () => {
    const {runner, ask, asked, say, gotFurther, endTurn, sentTexts} =
      setup(world);
    runner.listen();
    await runner.fire('t1', 'comment_added', comment);
    gotFurther('build');
    ask(1, 'build', null);
    await endTurn('build');
    expect(sentTexts()).toEqual([commented]);

    asked.splice(0, 1, question(1, 'build-session', null, true));
    say('build', 'Yes', {cause: {event: 'comment_added', byPerson: true}});
    await endTurn('build', 'end_turn', {reply: 'All done.'});

    expect(sentTexts()).toEqual([commented, 'Finished: All done. | Build']);
  });

  it('one that got work further in answer to a comment and then failed or was stopped counts once it goes on and is through', async () => {
    for (const stopReason of ['refusal', 'cancelled'] as const) {
      const {runner, gotFurther, endTurn, sentTexts} = setup({
        nodes: world.nodes?.slice(0, 4) ?? [],
        wires: world.wires?.slice(0, 2) ?? [],
      });
      runner.listen();
      await runner.fire('t1', 'comment_added', comment);
      gotFurther('build');
      await endTurn('build', stopReason);
      expect(sentTexts()).toEqual([commented]);

      await runner.continueAgent('t1', 'build');
      await endTurn('build', 'end_turn', {reply: 'All done.'});

      expect(sentTexts()).toEqual([
        commented,
        commented,
        'Finished: All done. | Build',
      ]);
    }
  });

  it('one that answered another comment while its agent waits on an answer leaves work got further to count after that, once', async () => {
    const {runner, ask, asked, say, gotFurther, endTurn, sentTexts} =
      setup(world);
    runner.listen();
    await runner.fire('t1', 'comment_added', comment);
    gotFurther('build');
    ask(1, 'build', null);
    // So the turn after it starts later than it was asked.
    await new Promise(resolve => setTimeout(resolve, 5));
    await endTurn('build');
    await runner.fire('t1', 'comment_added', comment);
    await endTurn('build');
    expect(sentTexts()).toEqual([commented, commented]);

    asked.splice(0, 1, question(1, 'build-session', null, true));
    say('build', 'Yes', {cause: {event: 'comment_added', byPerson: true}});
    await endTurn('build', 'end_turn', {reply: 'All done.'});

    expect(sentTexts()).toEqual([
      commented,
      commented,
      'Finished: All done. | Build',
    ]);
  });

  it('work got further in a turn that failed no longer counts once the person or an agent moves the task', async () => {
    const lettingGo: Array<(runner: GraphRunner) => Promise<unknown>> = [
      runner => runner.moveTask('t1', 'todo', 'person'),
      runner => runner.moveTask('t1', 'review', 'agent'),
    ];
    for (const letGo of lettingGo) {
      const {runner, gotFurther, endTurn, sentTexts} = setup({
        nodes: world.nodes?.slice(0, 4) ?? [],
        wires: world.wires?.slice(0, 2) ?? [],
        task: {columnId: 'doing'},
      });
      runner.listen();
      await runner.fire('t1', 'comment_added', comment);
      gotFurther('build');
      await endTurn('build', 'refusal');

      await letGo(runner);
      await runner.fire('t1', 'comment_added', comment);
      await endTurn('build');

      expect(sentTexts()).toEqual([commented, commented]);
    }
  });

  it('work got further in a turn that moved the task does not count once its question is answered', async () => {
    const {runner, asked, say, gotFurther, endTurn, sentTexts, taskNow} = setup(
      {...world, questions: [question(1, 'build-session', null)]},
    );
    runner.listen();
    await runner.fire('t1', 'comment_added', comment);
    gotFurther('build');
    runner.moveAfterTurn('build-session', {taskId: 't1', toColumnId: 'doing'});
    await endTurn('build');
    expect(taskNow().columnId).toBe('doing');

    asked.splice(0, 1, question(1, 'build-session', null, true));
    say('build', 'Yes', {cause: {event: 'comment_added', byPerson: true}});
    await endTurn('build');

    expect(sentTexts()).toEqual([commented]);
  });

  it('what is held back is what the turn that ended was told, and why', async () => {
    for (const [stopReason, questions, why] of [
      ['refusal', [], {why: 'failed', message: 'it refused'}],
      ['cancelled', [], {why: 'stopped'}],
      ['end_turn', [question(1, null, null)], {why: 'waits'}],
    ] as const) {
      const {runner, endTurn, taskNow} = setup({
        ...world,
        questions: [...questions],
      });
      runner.listen();
      await runner.fire('t1', 'task_created', {images: [shot]});

      await endTurn('build', stopReason);

      expect(taskNow().heldSends).toEqual([
        {
          nodeId: 'go',
          agentId: 'build',
          text: 'Go',
          images: [shot],
          event: 'task_created',
          ...why,
          at: expect.any(String),
        },
      ]);
    }
  });

  it("what is held back leaves out what had changed since last time: that is out of date once it's told again", async () => {
    const {runner, endTurn, taskNow, sentTexts} = setup({
      ...world,
      note: 'Changed since last time:\n- Goal: Sessions',
    });
    runner.listen();
    await runner.fire('t1', 'task_created', {});

    await endTurn('build', 'cancelled');

    expect(taskNow().heldSends[0]?.text).toBe('Go');
    await runner.continueAgent('t1', 'build');
    expect(sentTexts().filter(text => text === 'Go')).toHaveLength(2);
  });

  it("another agent's question, or one from an earlier turn, does not hold up one that got work further", async () => {
    for (const asker of ['reviewer-session', 'build-session', null]) {
      const {runner, gotFurther, endTurn, sentTexts} = setup({
        ...world,
        questions: [question(1, asker, null)],
      });
      runner.listen();
      await runner.fire('t1', 'task_created', {});
      gotFurther('build');

      await endTurn('build');

      expect(sentTexts()).toEqual(['Go', 'Finished:  | Build']);
    }

    const during = setup(world);
    during.runner.listen();
    await during.runner.fire('t1', 'task_created', {});
    during.gotFurther('build');
    during.ask(1, 'reviewer', null);
    await during.endTurn('build');
    expect(during.sentTexts()).toEqual(['Go', 'Finished:  | Build']);
  });

  it('one that got no work further while a question is open waits for the answer, and is told the same again once it comes', async () => {
    vi.useFakeTimers({toFake: ['Date']});
    vi.setSystemTime(new Date('2026-12-02T10:00:00.000Z'));
    const finished = 'Finished:  | Build';
    const {runner, asked, endTurn, sentTexts, taskNow, story} = setup({
      ...world,
      questions: [question(1, null, null)],
    });
    runner.listen();
    await runner.fire('t1', 'task_created', {});

    await endTurn('build');

    expect(sentTexts()).toEqual(['Go', finished]);
    expect(taskNow().heldSends).toEqual([
      {
        nodeId: 'go',
        agentId: 'build',
        text: 'Go',
        event: 'task_created',
        why: 'waits',
        at: '2026-12-02T10:00:00.000Z',
      },
    ]);
    // Nothing went wrong.
    expect(story('turn_stuck', 'work_stopped')).toEqual([]);

    asked.splice(0, 1, question(1, null, null, true));
    await runner.questionsSettled('t1');
    expect(sentTexts()).toEqual(['Go', finished, 'Go']);
    await endTurn('build');
    expect(sentTexts()).toEqual(['Go', finished, 'Go', finished]);
  });

  it('one does not wait for an answer with no work left, or when it was only answering a comment', async () => {
    const questions = [question(1, null, null)];
    const done = setup({
      ...world,
      questions,
      items: [item(1, {status: 'done'})],
    });
    const answering = setup({...world, questions});
    done.runner.listen();
    answering.runner.listen();

    await done.runner.fire('t1', 'task_created', {});
    await done.endTurn('build');
    await answering.runner.fire('t1', 'comment_added', comment);
    await answering.endTurn('build');

    expect(done.sentTexts()).toEqual(['Go', 'Finished:  | Build']);
    expect(done.taskNow().heldSends).toEqual([]);
    expect(answering.sentTexts()).toEqual([commented]);
    expect(answering.taskNow().heldSends).toEqual([]);
  });

  it('a work item left on as its turn ends is to do again, unless a question about it is open', async () => {
    const left = async (questions: QuestionRecord[]) => {
      const {runner, turnOn, endTurn, statuses, story} = setup({
        ...world,
        questions,
      });
      runner.listen();
      await runner.fire('t1', 'task_created', {});
      turnOn(1);
      await endTurn('build');
      expect(story('turn_stuck', 'work_stopped')).toEqual([]);
      return statuses();
    };

    expect(await left([])).toEqual(['todo', 'todo']);
    expect(await left([question(1, 'build-session', 'w1')])).toEqual([
      'active',
      'todo',
    ]);
    expect(await left([question(1, 'build-session', 'w1', true)])).toEqual([
      'todo',
      'todo',
    ]);
    expect(await left([question(1, 'build-session', 'w2')])).toEqual([
      'todo',
      'todo',
    ]);
  });

  it("a work item stays on as another agent's turn ends or fails", async () => {
    for (const stopReason of ['end_turn', 'refusal'] as const) {
      const {runner, say, turnOn, endTurn, statuses} = setup(world);
      runner.listen();
      await runner.fire('t1', 'task_created', {});
      turnOn(1);
      say('reviewer', 'Hello');

      await endTurn('reviewer', stopReason);

      expect(statuses()).toEqual(['active', 'todo']);
    }
  });

  it('one that fails or ends short logs that the agent got stuck, and sets off On agent failed, then On agent finished', async () => {
    for (const [stopReason, failure, message] of [
      [null, exited, 'The agent exited.'],
      ['max_tokens', null, 'it ran out of room to answer'],
      ['refusal', null, 'it refused'],
      ['max_turn_requests', null, 'its turn ended with "max_turn_requests"'],
      [null, null, 'its turn ended with "an error"'],
    ] as const) {
      const {runner, endTurn, sentTexts, story, boardEvents} = setup(world);
      runner.listen();
      await runner.fire('t1', 'task_created', {});
      boardEvents.changed.mockClear();

      await endTurn('build', stopReason, {failure});

      expect(story('turn_stuck', 'work_stopped')).toEqual([
        ['turn_stuck', {agent: 'Build', why: 'failed', message}],
      ]);
      expect(sentTexts()).toEqual([
        'Go',
        `Stuck: ${message} | Build`,
        'Finished:  | Build',
      ]);
      expect(boardEvents.changed).toHaveBeenCalledWith('t1');
    }
  });

  it('what a stuck agent was told is kept, with its pictures, and continue tells it again', async () => {
    vi.useFakeTimers({toFake: ['Date']});
    vi.setSystemTime(new Date('2026-12-02T10:00:00.000Z'));
    const passOn = onComment(send('pass', '{comment}'));
    for (const [sent, nodeId, text] of [
      [passOn, 'pass', 'Hm'],
      [{}, null, commented],
    ] as const) {
      const {runner, endTurn, taskNow, agentSessionService} = setup(sent);
      runner.listen();
      await runner.fire('t1', 'comment_added', {...comment, images: [shot]});

      await endTurn('build', null, {failure: exited});

      expect(taskNow().heldSends).toEqual([
        {
          nodeId,
          agentId: 'build',
          text,
          images: [shot],
          event: 'comment_added',
          why: 'failed',
          message: 'The agent exited.',
          at: '2026-12-02T10:00:00.000Z',
        },
      ]);

      expect(await runner.continueAgent('t1', 'build')).toBeNull();
      const [first, again] = agentSessionService.send.mock.calls;
      expect(again?.slice(1)).toEqual(first?.slice(1));
      expect(taskNow().heldSends).toEqual([]);
    }
  });

  it('what a stopped agent was told is kept too, but sets off no On agent failed', async () => {
    const {runner, sessionService, taskNow, sentTexts, story} = setup(world);
    runner.listen();
    await runner.fire('t1', 'task_created', {});

    await sessionService.stop('build-session');
    await settle();

    expect(taskNow().heldSends).toMatchObject([
      {nodeId: 'go', agentId: 'build', text: 'Go', why: 'stopped'},
    ]);
    expect(story('turn_stuck', 'work_stopped')).toEqual([
      [
        'work_stopped',
        {agent: 'Build', why: 'stopped', message: 'Build was stopped.'},
      ],
    ]);
    expect(sentTexts()).toEqual(['Go', 'Finished:  | Build']);
  });

  it('the work item a stuck or stopped agent had on is to do again, and its story says so once', async () => {
    for (const [stopReason, type] of [
      ['refusal', 'turn_stuck'],
      ['cancelled', 'work_stopped'],
    ] as const) {
      const {runner, turnOn, endTurn, statuses, story} = setup(DO_WORK);
      runner.listen();
      await runner.moveTask('t1', 'doing', 'person');
      turnOn(1);

      await endTurn('build', stopReason);

      expect(statuses()).toEqual(['todo', 'todo']);
      expect(
        story('turn_stuck', 'work_stopped').map(([logged]) => logged),
      ).toEqual([type]);
    }
  });

  it("the person's own message failing is theirs to send again, unless a work item was on", async () => {
    for (const [on, said] of [
      [false, []],
      [true, ['turn_stuck']],
    ] as const) {
      const {runner, say, turnOn, endTurn, taskNow, story, statuses} =
        setup(world);
      runner.listen();
      say('build', 'Hello');
      if (on) turnOn(1);

      await endTurn('build', null, {failure: exited});

      expect(taskNow().heldSends).toEqual([]);
      expect(statuses()).toEqual(['todo', 'todo']);
      expect(story('turn_stuck', 'work_stopped').map(([type]) => type)).toEqual(
        said,
      );
    }
  });

  it("one of a task's story, of a project's chat, or of a task that is gone, sets off nothing", async () => {
    const {runner, turnEnds, sentTexts, logged, locks} = setup(world);
    runner.listen();
    const end: TurnEnd = {
      stopReason: 'refusal',
      failure: null,
      cause: {event: 'task_created', byPerson: false},
      prompt: {text: 'Go', images: []},
      startedAt: new Date(0),
    };

    for (const listener of turnEnds) {
      listener(record('story-t1', null), null, end);
      listener(record('chat', null, null), null, end);
    }
    await settle();
    expect(locks.run).not.toHaveBeenCalled();
    for (const listener of turnEnds) {
      listener(record('build-session', 'build', 'nope'), null, end);
    }
    await settle();

    expect(sentTexts()).toEqual([]);
    expect(logged).toEqual([]);
  });

  it('settles once every turn that ended has been handled, and the session service has told them all', async () => {
    const {runner, turnOn, workItemTurns, sessionService, endTurn, sentTexts} =
      setup(world);
    runner.listen();
    await runner.fire('t1', 'task_created', {});
    turnOn(1);
    let snapshotted = () => {};
    workItemTurns.stop.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          snapshotted = () => resolve(null);
        }),
    );
    await endTurn('build');

    let settled = false;
    const settling = runner.settle().then(() => {
      settled = true;
    });
    await settle();
    expect(settled).toBe(false);
    snapshotted();
    await settling;

    expect(sessionService.told).toHaveBeenCalled();
    // It doesn't wait for the turn that started.
    expect(sentTexts()).toEqual(['Go', 'Finished:  | Build']);
  });

  it('settles though handling one failed', async () => {
    const {runner, turnOn, endTurn, workItemTurns} = setup(world);
    runner.listen();
    await runner.fire('t1', 'task_created', {});
    turnOn(1);
    workItemTurns.stop.mockRejectedValueOnce(new Error('The disk is full.'));
    await endTurn('build');

    expect(workItemTurns.stop).toHaveBeenCalledOnce();
    await expect(runner.settle()).resolves.toBeUndefined();
  });

  it('are no longer heard when told to stop listening', async () => {
    const {runner, turnEnds} = setup(world);
    const stop = runner.listen();
    expect(turnEnds.size).toBe(1);

    stop();

    expect(turnEnds.size).toBe(0);
  });
});

describe('a comment on an agent at work', () => {
  const comment = {values: {comment: 'Hm'}};
  const commented = 'The person commented on TUK-12: Hm';
  /** Build does the work items, and says so once it stops. */
  const world = doWork(
    [
      node('finished', 'session_finished', {agentId: 'build'}),
      node('is', 'task_is', {states: ['idle']}),
      send('next', 'Finished', 'reviewer'),
    ],
    [wire('finished', 'is'), wire('is', 'next', 'idle')],
  );
  const working = async () => {
    const all = setup(world);
    all.runner.listen();
    await all.runner.moveTask('t1', 'doing', 'person');
    all.turnOn(1);
    return all;
  };

  it('interrupts it, and goes on with its work and its work item', async () => {
    const {runner, agentSessionService, sessionService, statuses} =
      await working();

    await runner.fire('t1', 'comment_added', comment);
    await settle();

    expect(agentSessionService.send.mock.calls[1]?.slice(2)).toEqual([
      commented,
      {
        source: {from: 'Workflow'},
        cause: {event: 'task_moved', byPerson: true},
        whenBusy: 'interrupt',
        workItemId: 'w1',
        note: '(You were interrupted to read this. Answer it, then carry on with what you were doing. If this tells you to stop or wait, use pause instead.)',
      },
    ]);
    expect(sessionService.causes('build-session')).toEqual([
      {event: 'task_moved', byPerson: true},
    ]);
    expect(statuses()).toEqual(['active', 'todo']);
  });

  it("isn't a pause: nothing is held back or logged, and it is through once the comment's turn ends", async () => {
    const {runner, endTurn, sentTexts, taskNow, story} = await working();

    await runner.fire('t1', 'comment_added', comment);
    await settle();
    expect(taskNow().heldSends).toEqual([]);
    expect(story('work_stopped', 'turn_stuck')).toEqual([]);
    expect(sentTexts()).toEqual(['Do the work items', commented]);

    await endTurn('build');
    expect(sentTexts()).toEqual(['Do the work items', commented, 'Finished']);
  });

  it('keeps what it got further, and the move it asked for, until then', async () => {
    const {runner, gotFurther, endTurn, taskNow, workItemTurns} =
      await working();
    gotFurther('build');
    runner.moveAfterTurn('build-session', {taskId: 't1', toColumnId: 'review'});

    await runner.fire('t1', 'comment_added', comment);
    await settle();
    expect(taskNow().columnId).toBe('doing');
    expect(workItemTurns.gotFurther).toHaveBeenCalledWith('build-session');

    await endTurn('build');
    expect(taskNow().columnId).toBe('review');
  });

  it('leaves the agents it is not for at work', async () => {
    const {runner, sessionService} = await working();

    await runner.fire('t1', 'comment_added', {
      ...comment,
      mentions: ['reviewer'],
    });
    await settle();

    expect(sessionService.causes('build-session')).toEqual([
      {event: 'task_moved', byPerson: false},
    ]);
    expect(sessionService.causes('reviewer-session')).toEqual([
      {event: 'comment_added', byPerson: true},
    ]);
  });

  it('that failed before it could go on is held back as work', async () => {
    const {runner, endTurn, taskNow} = await working();
    await runner.fire('t1', 'comment_added', comment);
    await settle();

    await endTurn('build', 'refusal');

    expect(taskNow().heldSends).toMatchObject([
      {text: commented, event: 'task_moved', why: 'failed'},
    ]);
  });
});

describe('stopping one agent', () => {
  it('stops only that one, holding back what it was told until the person says', async () => {
    const {runner, say, sessionService, taskNow, sentTexts, story} =
      setup(DO_WORK);
    runner.listen();
    await runner.moveTask('t1', 'doing', 'person');
    say('reviewer', 'Look', {cause: {event: 'task_moved', byPerson: false}});

    await runner.stopAgent('t1', 'build');

    expect(sessionService.stop.mock.calls).toEqual([['build-session']]);
    expect(sessionService.causes('reviewer-session')).toHaveLength(1);
    expect(taskNow().heldSends).toMatchObject([
      {agentId: 'build', text: 'Do the work items', why: 'stopped'},
    ]);
    expect(story('work_stopped')).toHaveLength(1);

    expect(await runner.continueAgent('t1', 'build')).toBeNull();
    expect(taskNow().heldSends).toEqual([]);
    expect(sentTexts()).toEqual(['Do the work items', 'Do the work items']);
  });

  it('keeps one for each agent, and continues only the one it is told to', async () => {
    const {runner, taskNow, sentTo} = setup({
      task: {
        columnId: 'doing',
        heldSends: [held, {...held, agentId: 'reviewer', text: 'Check it'}],
      },
    });

    await runner.continueAgent('t1', 'reviewer');

    expect(sentTo()).toEqual(['reviewer']);
    expect(taskNow().heldSends).toEqual([held]);
  });

  it('goes on with its work when a comment on it while stopped failed too', async () => {
    const {runner, endTurn, taskNow, sentTexts} = setup(DO_WORK);
    runner.listen();
    await runner.moveTask('t1', 'doing', 'person');
    await endTurn('build', 'refusal');
    await runner.fire('t1', 'comment_added', {values: {comment: 'Why?'}});
    await endTurn('build', 'max_tokens');

    const both = 'Do the work items\n\nThe person commented on TUK-12: Why?';
    expect(taskNow().heldSends).toEqual([
      {
        nodeId: 'do-work',
        agentId: 'build',
        text: both,
        event: 'task_moved',
        why: 'failed',
        message: 'it ran out of room to answer',
        at: expect.any(String),
      },
    ]);
    await runner.continueAgent('t1', 'build');
    expect(sentTexts().at(-1)).toBe(both);
  });

  it('tells it what was still queued for it too, once it goes on', async () => {
    const {runner, taskNow, sentTexts} = setup(DO_WORK);
    runner.listen();
    await runner.fire('t1', 'comment_added', {values: {comment: 'Hm'}});
    await runner.moveTask('t1', 'doing', 'person');

    await runner.stopAgent('t1', 'build');

    expect(taskNow().heldSends).toHaveLength(1);
    await runner.continueAgent('t1', 'build');
    expect(sentTexts().at(-1)).toBe(
      'The person commented on TUK-12: Hm\n\nDo the work items',
    );
  });

  it('does nothing for one that is not at anything, or has not worked on it', async () => {
    const {runner, sessionService, taskNow} = setup({
      sessions: [session('build')],
    });

    await runner.stopAgent('t1', 'build');
    await runner.stopAgent('t1', 'reviewer');

    expect(sessionService.stop).not.toHaveBeenCalled();
    expect(taskNow().heldSends).toEqual([]);
  });
});

describe('an agent pausing itself', () => {
  const wait = {values: {comment: 'Wait for the key'}};
  /** Build goes on by itself whenever it stops with nothing in the way. */
  const world = doWork(
    [
      node('finished', 'session_finished', {agentId: 'build'}),
      node('is', 'task_is', {states: ['idle']}),
      send('carry-on', 'Carry on'),
    ],
    [wire('finished', 'is'), wire('is', 'carry-on', 'idle')],
  );
  const paused = async () => {
    const all = setup(world);
    all.runner.listen();
    await all.runner.moveTask('t1', 'doing', 'person');
    await all.runner.fire('t1', 'comment_added', wait);
    await settle();
    all.runner.pause('build-session', ' the key ');
    await all.endTurn('build');
    return all;
  };

  it('is paused once its turn ends, saying what for, and nothing sets it going', async () => {
    const {taskNow, story, sentTexts} = await paused();

    expect(taskNow().heldSends).toEqual([
      {
        nodeId: null,
        agentId: 'build',
        text: 'Go on with what you were doing on TUK-12.',
        event: 'task_moved',
        why: 'told',
        message: 'the key',
        at: expect.any(String),
      },
    ]);
    expect(story('work_stopped')).toEqual([
      [
        'work_stopped',
        {agent: 'Build', why: 'told', message: 'Build paused: the key'},
      ],
    ]);
    expect(sentTexts()).toHaveLength(2);
  });

  it('is told to go on with its work once the person continues it, and is through after that', async () => {
    const {runner, endTurn, sentTexts} = await paused();

    await runner.continueAgent('t1', 'build');
    await endTurn('build');

    expect(sentTexts().slice(2)).toEqual([
      'Go on with what you were doing on TUK-12.',
      'Carry on',
    ]);
  });

  it('stays paused through a comment that only asks something', async () => {
    const {runner, endTurn, agentSessionService, taskNow, sentTexts} =
      await paused();
    const before = taskNow().heldSends;

    await runner.fire('t1', 'comment_added', {values: {comment: 'Why?'}});
    expect(agentSessionService.send.mock.lastCall?.[3].note).toBe(
      '(You are paused. If this tells you to go on, use resume, then carry on. Otherwise only answer it.)',
    );
    await endTurn('build');

    expect(taskNow().heldSends).toEqual(before);
    expect(sentTexts()).toHaveLength(3);
  });

  it('goes on in the turn of a comment that says to, which counts as work', async () => {
    const {runner, endTurn, taskNow, sentTexts} = await paused();

    await runner.fire('t1', 'comment_added', {values: {comment: 'Go on'}});
    expect(await runner.resume('t1', 'build', 'build-session')).toBe(
      'Go on with what you were doing on TUK-12.',
    );
    expect(taskNow().heldSends).toEqual([]);
    await endTurn('build');

    expect(sentTexts().at(-1)).toBe('Carry on');
  });

  it('has nothing to take away when it is not paused', async () => {
    const {runner, taskNow} = setup(world);

    expect(await runner.resume('t1', 'build', 'build-session')).toBeNull();
    expect(taskNow().heldSends).toEqual([]);
  });

  it('drops the move it asked for in that turn', async () => {
    const {runner, endTurn, taskNow} = setup(world);
    runner.listen();
    await runner.moveTask('t1', 'doing', 'person');
    runner.moveAfterTurn('build-session', {taskId: 't1', toColumnId: 'review'});
    runner.pause('build-session', '');

    await endTurn('build');

    expect(taskNow().columnId).toBe('doing');
    expect(taskNow().heldSends[0]).not.toHaveProperty('message');
  });
});

describe('a question taken back with no answer', () => {
  it('pauses the agent that asked, putting back its work item, and tells it so once it continues', async () => {
    const {runner, statuses, taskNow, sentTexts} = setup({
      task: {columnId: 'doing', heldSends: [waits]},
      items: [item(1, {status: 'active'})],
      turnedOnBy: 'build',
      sessions: [session('build')],
    });

    await runner.unanswered('t1', 'build', {
      text: 'The person took back Q1.',
      event: 'task_moved',
    });
    await runner.questionsSettled('t1');

    expect(statuses()).toEqual(['todo']);
    expect(sentTexts()).toEqual([]);
    expect(taskNow().heldSends).toMatchObject([
      {agentId: 'build', event: 'task_moved', why: 'unanswered'},
    ]);

    await runner.continueAgent('t1', 'build');
    expect(sentTexts()).toEqual(['The person took back Q1.']);
  });

  it('no longer holds it back once it is told an answer', async () => {
    const {runner, taskNow} = setup({task: {heldSends: [held]}});

    await runner.answered('t1', 'build');

    expect(taskNow().heldSends).toEqual([]);
  });
});

describe("an agent's own move", () => {
  it('is made once its turn ends, as the agent', async () => {
    const {runner, say, endTurn, taskNow, story} = setup();
    runner.listen();
    say('build', 'Put this in review');

    runner.moveAfterTurn('build-session', {taskId: 't1', toColumnId: 'review'});
    await settle();
    expect(taskNow().columnId).toBe('todo');
    await endTurn('build');

    expect(taskNow().columnId).toBe('review');
    expect(story('moved')).toEqual([
      [
        'moved',
        {
          from: 'To do',
          to: 'Review',
          colors: {from: 'gray', to: 'purple'},
          by: 'agent',
          agent: 'Build',
        },
      ],
    ]);

    // Once.
    await runner.moveTask('t1', 'todo', 'person');
    say('build', 'Hello');
    await endTurn('build');
    expect(taskNow().columnId).toBe('todo');
  });

  it("isn't made by another agent's turn, and waits while its own waits for an answer", async () => {
    const {runner, ask, asked, say, endTurn, taskNow} = setup();
    runner.listen();
    say('build', 'Put this in review');
    say('reviewer', 'Hello');
    runner.moveAfterTurn('build-session', {taskId: 't1', toColumnId: 'review'});

    await endTurn('reviewer');
    ask(1, 'build', null);
    await endTurn('build');
    expect(taskNow().columnId).toBe('todo');

    asked.splice(0, 1, question(1, 'build-session', null, true));
    say('build', 'Yes');
    await endTurn('build');
    expect(taskNow().columnId).toBe('review');
  });

  it('is dropped when its turn fails or is stopped', async () => {
    for (const stopReason of [null, 'cancelled'] as const) {
      const {runner, say, endTurn, taskNow} = setup();
      runner.listen();
      say('build', 'Put this in review');
      runner.moveAfterTurn('build-session', {
        taskId: 't1',
        toColumnId: 'review',
      });

      await endTurn('build', stopReason);
      say('build', 'Hello');
      await endTurn('build');

      expect(taskNow().columnId).toBe('todo');
    }
  });

  it('starts the work where it goes, like any move', async () => {
    const {runner, say, endTurn, sentTexts} = setup(DO_WORK);
    runner.listen();
    say('build', 'Start it');
    runner.moveAfterTurn('build-session', {taskId: 't1', toColumnId: 'doing'});

    await endTurn('build');

    expect(sentTexts()).toEqual(['Do the work items']);
  });

  it('is logged with why when it is blocked, and its work still counts as finished', async () => {
    const {runner, endTurn, taskNow, story, sentTexts} = setup(
      doWork(
        [
          node('before', 'before_task_moved'),
          node('by-agent', 'moved_by', {by: 'agent'}),
          node('no', 'refuse', {reason: 'Only the person.'}),
          node('finished', 'session_finished'),
          send('next', 'Carry on'),
        ],
        [
          wire('before', 'by-agent'),
          wire('by-agent', 'no', 'yes'),
          wire('finished', 'next'),
        ],
      ),
    );
    runner.listen();
    await runner.moveTask('t1', 'doing', 'person');
    runner.moveAfterTurn('build-session', {taskId: 't1', toColumnId: 'review'});

    await endTurn('build');

    expect(taskNow().columnId).toBe('doing');
    expect(sentTexts()).toEqual(['Do the work items', 'Carry on']);
    expect(story('move_refused')).toEqual([
      [
        'move_refused',
        {
          from: 'In progress',
          to: 'Review',
          by: 'agent',
          agent: 'Build',
          message: 'Only the person.',
        },
      ],
    ]);
  });
});

describe('halt', () => {
  it("stops the task's agents and the work item that is on, which goes back to do", async () => {
    const {runner, say, turnOn, statuses, taskNow, sessionService, story} =
      setup({
        ...DO_WORK,
        sessions: [
          session('idle'),
          session('else', {taskId: 't2', status: 'working'}),
        ],
      });
    runner.listen();
    say('reviewer', 'Hello');
    await runner.moveTask('t1', 'doing', 'person');
    turnOn(1);

    await runner.halt('t1');
    await settle();

    expect(sessionService.stop.mock.calls.map(([id]) => id).sort()).toEqual([
      'build-session',
      'reviewer-session',
    ]);
    expect(
      sessionService.afterTurn.mock.calls.map(([id]) => id).sort(),
    ).toEqual(['build-session', 'reviewer-session']);
    expect(statuses()).toEqual(['todo', 'todo']);
    expect(taskNow()).toMatchObject({columnId: 'doing', heldSends: []});
    expect(story('work_stopped', 'turn_stuck')).toEqual([]);
  });

  it('drops the move an agent asked for in the turn it stops', async () => {
    const {runner, say, endTurn, taskNow} = setup();
    runner.listen();
    say('build', 'Put this in review');
    runner.moveAfterTurn('build-session', {taskId: 't1', toColumnId: 'review'});

    await runner.halt('t1');
    await settle();
    say('build', 'Hello');
    await endTurn('build');

    expect(taskNow().columnId).toBe('todo');
  });
});

describe('approving', () => {
  /** Moved to Done, Build hands the work over. */
  const handOver: World = {
    task: {columnId: 'review'},
    items: [item(1, {status: 'done'})],
    nodes: [
      node('moved', 'task_moved'),
      node('into-done', 'column_is', {columnIds: ['done'], which: 'to'}),
      send('hand-over', 'Hand it over'),
    ],
    wires: [wire('moved', 'into-done'), wire('into-done', 'hand-over', 'done')],
  };

  it('comes with the move to Done, once its agent has handed the work over', async () => {
    const {runner, endTurn, taskNow, taskService, sentTexts, logged} =
      setup(handOver);
    runner.listen();

    await runner.moveTask('t1', 'done', 'person');
    expect(sentTexts()).toEqual(['Hand it over']);
    expect(taskService.approveTask).not.toHaveBeenCalled();
    await endTurn('build');

    expect(taskService.approveTask.mock.calls).toEqual([['t1']]);
    expect(taskNow().approvedAt).not.toBeNull();
    expect(logged.at(-1)).toEqual(['approved', {}]);
  });

  it('comes at once where nothing is to be done first, and in no other column', async () => {
    const {runner, taskService} = setup();

    await runner.moveTask('t1', 'review', 'person');
    expect(taskService.approveTask).not.toHaveBeenCalled();
    await runner.moveTask('t1', 'done', 'person');
    expect(taskService.approveTask.mock.calls).toEqual([['t1']]);
  });

  it('waits when something would be lost, saying what', async () => {
    const said = async (leftovers: Leftovers) => {
      const {runner, endTurn, taskService, story} = setup({
        ...handOver,
        leftovers,
      });
      runner.listen();
      await runner.moveTask('t1', 'done', 'person');
      await endTurn('build');
      expect(taskService.approveTask).not.toHaveBeenCalled();
      expect(story('approved')).toEqual([]);
      const lost = story('would_lose').map(([, data]) => data);
      expect(lost).toEqual([{...leftovers, message: expect.any(String)}]);
      return (lost[0] as {message: string}).message;
    };

    expect(await said({uncommitted: ['a.ts'], commitsOnNoBranch: 0})).toBe(
      'Its folder still has 1 changed file not handed over.',
    );
    expect(await said({uncommitted: [], commitsOnNoBranch: 2})).toBe(
      'Its folder still has 2 commits on no branch.',
    );
    expect(
      await said({uncommitted: ['a.ts', 'b.ts'], commitsOnNoBranch: 1}),
    ).toBe(
      'Its folder still has 2 changed files not handed over and 1 commit on no branch.',
    );
  });

  it('waits for an open question, another agent, or a send held back', async () => {
    for (const world of [
      {questions: [question(1, null, null)]},
      {sessions: [session('reviewer', {status: 'working'})]},
      {sessions: [session('reviewer', {queued: [NEXT]})]},
      {task: {heldSends: [held]}},
    ] satisfies World[]) {
      const {runner, taskService, story} = setup(world);
      await runner.moveTask('t1', 'done', 'workflow');
      expect(taskService.approveTask).not.toHaveBeenCalled();
      expect(story('would_lose')).toEqual([]);
    }
  });

  it('waits when its agent got stuck handing it over, until continue has it done', async () => {
    const {runner, endTurn, taskService} = setup(handOver);
    runner.listen();
    await runner.moveTask('t1', 'done', 'person');

    await endTurn('build', 'refusal');
    expect(taskService.approveTask).not.toHaveBeenCalled();
    await runner.continueAgent('t1', 'build');
    await endTurn('build');

    expect(taskService.approveTask).toHaveBeenCalledOnce();
  });

  it('anyway approves it whatever would be lost, stopping its agents first', async () => {
    const {runner, say, taskService, sessionService, logged} = setup({
      task: {columnId: 'done'},
      leftovers: {uncommitted: ['a.ts'], commitsOnNoBranch: 0},
    });
    say('build', 'Hello');

    expect(await runner.approveAnyway('t1')).toBe(true);

    expect(sessionService.stop.mock.calls).toEqual([['build-session']]);
    expect(taskService.approveTask.mock.calls).toEqual([['t1']]);
    expect(sessionService.stop.mock.invocationCallOrder[0]).toBeLessThan(
      taskService.approveTask.mock.invocationCallOrder[0] ?? Number.NaN,
    );
    expect(logged).toEqual([['approved', {}]]);
  });

  it('anyway does nothing for a task not in a done column, approved already, or cancelled', async () => {
    for (const changes of [
      {columnId: 'review'},
      {columnId: 'done', approvedAt: new Date(0)},
      {columnId: 'done', cancelledAt: new Date(0)},
    ]) {
      const {runner, taskService, logged} = setup({task: changes});
      expect(await runner.approveAnyway('t1')).toBe(false);
      expect(taskService.approveTask).not.toHaveBeenCalled();
      expect(logged).toEqual([]);
    }
  });
});

describe('recovering after tukod was closed', () => {
  const told = {
    text: 'Do the work items',
    source: {from: 'Workflow', nodeId: 'go'},
    cause: {event: 'task_moved', byPerson: false},
  };
  /** Build was told to do the work, and tukod closed before its turn ended. */
  const cutOff: World = {
    task: {columnId: 'doing'},
    sessions: [session('build')],
    past: [['build-session', 'prompt', told]],
  };
  const w2On: World = {
    items: [item(1, {status: 'done'}), item(2, {status: 'active'})],
    turnedOnBy: 'build',
  };

  it('stops a work item that was on, for the person to say to go on', async () => {
    vi.useFakeTimers({toFake: ['Date']});
    vi.setSystemTime(new Date('2026-12-02T10:00:00.000Z'));
    const {runner, statuses, taskNow, story, sentTexts} = setup({
      ...cutOff,
      ...w2On,
    });

    await runner.recover();

    expect(statuses()).toEqual(['done', 'todo']);
    expect(taskNow().heldSends).toEqual([
      {
        nodeId: 'go',
        agentId: 'build',
        text: 'Do the work items',
        event: 'task_moved',
        why: 'stopped',
        message: 'tukod was closed',
        at: '2026-12-02T10:00:00.000Z',
      },
    ]);
    expect(story('turn_stuck')).toEqual([
      ['turn_stuck', {message: 'tukod was closed while W2 was being done.'}],
    ]);
    expect(sentTexts()).toEqual([]);

    await runner.continueAgent('t1', 'build');
    expect(sentTexts()).toEqual(['Do the work items']);
  });

  it('keeps what an agent was told when no work item was on, too', async () => {
    const {runner, taskNow, story} = setup(cutOff);

    await runner.recover();

    expect(taskNow().heldSends).toMatchObject([{text: 'Do the work items'}]);
    expect(story('turn_stuck')).toEqual([
      ['turn_stuck', {message: 'tukod was closed while an agent was working.'}],
    ]);
  });

  it("leaves the person's own message for them to send again, saying so only when a work item was on", async () => {
    const past: World['past'] = [['build-session', 'prompt', {text: 'Hello'}]];
    const only = setup({...cutOff, past});
    const working = setup({...cutOff, ...w2On, past});

    await only.runner.recover();
    await working.runner.recover();

    expect(only.logged).toEqual([]);
    expect(only.taskNow().heldSends).toEqual([]);
    expect(working.statuses()).toEqual(['done', 'todo']);
    expect(working.taskNow().heldSends).toEqual([]);
    expect(working.story('turn_stuck')).toHaveLength(1);
  });

  it('keeps what an agent was told without what had changed since last time', async () => {
    const note = 'Changed since last time:\n- Goal: Sessions';
    const {runner, taskNow} = setup({
      ...cutOff,
      past: [
        [
          'build-session',
          'prompt',
          {...told, text: `${told.text}\n\n${note}`, note},
        ],
      ],
    });

    await runner.recover();

    expect(taskNow().heldSends[0]?.text).toBe('Do the work items');
  });

  it('leaves an agent that had asked something before it was cut off to go on from the answer', async () => {
    const {runner, statuses, logged, taskNow} = setup({
      ...cutOff,
      ...w2On,
      questions: [question(1, 'build-session', 'w2')],
    });

    await runner.recover();

    expect(statuses()).toEqual(['done', 'active']);
    expect(logged).toEqual([]);
    expect(taskNow().heldSends).toEqual([]);
  });

  it('keeps what an agent was told though a question from an earlier turn of its is open', async () => {
    const at = (minute: number) => new Date(Date.UTC(2026, 11, 2, 9, minute));
    const recovered = async (askedAt: Date) => {
      const {runner, statuses, story, taskNow} = setup({
        ...cutOff,
        ...w2On,
        questions: [
          {...question(1, 'build-session', 'w1'), createdAt: askedAt},
        ],
        past: [
          ['build-session', 'prompt', {text: 'Hello'}, at(0)],
          ['build-session', 'stop', {stopReason: 'end_turn'}, at(2)],
          ['build-session', 'prompt', told, at(5)],
        ],
      });
      await runner.recover();
      expect(statuses()).toEqual(['done', 'todo']);
      return [taskNow().heldSends[0]?.text, story('turn_stuck').length];
    };

    expect(await recovered(at(1))).toEqual(['Do the work items', 1]);
    // One asked in the turn that was cut off: it goes on from the answer.
    expect(await recovered(at(6))).toEqual([undefined, 0]);
  });

  it('puts back a work item left on in a turn that had ended, with nothing to go on with', async () => {
    const {runner, statuses, logged, taskNow} = setup({
      ...cutOff,
      ...w2On,
      past: [
        ['build-session', 'prompt', told],
        ['build-session', 'stop', {stopReason: 'end_turn'}],
      ],
    });

    await runner.recover();

    expect(statuses()).toEqual(['done', 'todo']);
    expect(logged).toEqual([]);
    expect(taskNow().heldSends).toEqual([]);
  });

  it('leaves turns that had ended, conversations that were cleared, and closed tasks alone', async () => {
    const prompt = ['build-session', 'prompt', told] as const;
    for (const world of [
      {past: [prompt, ['build-session', 'stop', {stopReason: 'end_turn'}]]},
      {past: [prompt, ['build-session', 'failed', {message: 'No.'}]]},
      {past: []},
      {sessions: [session('build', {clearedAt: new Date(0)})]},
      {task: {columnId: 'doing', cancelledAt: new Date(0)}},
      {task: {columnId: 'doing', approvedAt: new Date(0)}},
    ] satisfies World[]) {
      const {runner, logged, taskNow} = setup({...cutOff, ...world});

      await runner.recover();

      expect(logged).toEqual([]);
      expect(taskNow().heldSends).toEqual([]);
    }
  });

  it('leaves a work item that waits on an answer on, and what waits on one waiting', async () => {
    const {runner, statuses, logged, taskNow} = setup({
      ...cutOff,
      ...w2On,
      task: {columnId: 'doing', heldSends: [waits]},
      questions: [question(1, 'build-session', 'w2')],
      past: [
        ['build-session', 'prompt', told],
        ['build-session', 'stop', {stopReason: 'end_turn'}],
      ],
    });

    await runner.recover();

    expect(statuses()).toEqual(['done', 'active']);
    expect(logged).toEqual([]);
    expect(taskNow().heldSends).toEqual([waits]);
  });

  it('approves tasks in a done column that would lose nothing, in every project', async () => {
    const {runner, taskService} = setup({
      task: {columnId: 'done'},
      others: [
        task(2, 'done', {id: 'g2', projectId: 'p2'}),
        task(3, 'done', {approvedAt: new Date(0)}),
        task(4, 'done', {cancelledAt: new Date(0)}),
        task(5, 'review'),
        task(6, null),
      ],
    });

    await runner.recover();

    expect(taskService.approveTask.mock.calls.map(([id]) => id).sort()).toEqual(
      ['g2', 't1'],
    );
  });

  it('keeps a task in a done column that would lose something', async () => {
    const {runner, taskService, story} = setup({
      task: {columnId: 'done'},
      leftovers: {uncommitted: ['a.ts'], commitsOnNoBranch: 0},
    });

    await runner.recover();

    expect(taskService.approveTask).not.toHaveBeenCalled();
    expect(story('would_lose')).toHaveLength(1);
  });
});
