import type {PromptImage, StopReason} from '@tukod/infra-agent';
import type {
  ColumnCategory,
  ColumnColor,
  ColumnRecord,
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
import type {SendOptions, TurnFailure} from '../sessions/live-session';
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
  runningNodeId: null,
  sendCounts: {},
  heldSend: null,
  ...stamped,
  ...changes,
});

const column = (
  id: string,
  name: string,
  category: ColumnCategory,
  color: ColumnColor,
  agentId: string | null = 'build',
): ColumnRecord => ({
  id,
  workflowId: 'board',
  name,
  position: 1,
  category,
  color,
  agentId,
  ...stamped,
});

/** To do, In progress, Review and Done, left to right. Review is Reviewer's. */
const columns = [
  column('todo', 'To do', 'unstarted', 'gray'),
  column('doing', 'In progress', 'started', 'amber'),
  column('review', 'Review', 'started', 'purple', 'reviewer'),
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

/** A Send node to the agent of the column the task is in. */
const sendColumn = (id: string, text: string) =>
  node(id, 'send', {to: 'column', text});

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

/** Q1, Q2, … of the task, asked by the session, on a turn doing the work item. */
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
  /** TUK-12's own fields, over a task in To do. */
  task?: Partial<TaskRecord>;
  /** Tasks besides TUK-12. */
  others?: TaskRecord[];
  items?: WorkItemRecord[];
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
  end: (reason: StopReason) => void;
  fail: (error: Error) => void;
}

/**
 * Mocks that answer the way the real ones do: task t1, TUK-12, is on a board
 * with `columns`, Build and Reviewer, and the graph of `nodes` and `wires`.
 * Tasks, work items and questions are saved as they change. An agent sent
 * something starts a turn, or queues it while on one; the turn goes on until
 * the test ends it with `endTurn`, or something stops it.
 */
function setup({
  nodes = [],
  wires = [],
  columns: boardColumns = columns,
  task: taskChanges = {},
  others = [],
  items = [item(1), item(2)],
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
    agents: [build, reviewer],
    nodes,
    wires,
  };

  const save = (
    sessionId: string,
    type: string,
    data: unknown,
    workItemId: string | null,
  ): SessionEventRecord => {
    const saved = {
      id: `e${events.length + 1}`,
      sessionId,
      seq: events.length + 1,
      createdAt: new Date(0),
      type,
      data,
      workItemId,
    };
    events.push(saved);
    return saved;
  };

  // The agents' turns.
  const turnEnds = new Set<TurnEndListener>();
  const running = new Map<string, Prompt>();
  const waiting = new Map<string, Prompt[]>();
  const telling = new Set<Promise<void>>();
  const change = (id: string, changes: Partial<SessionState>) => {
    const now = states.get(id);
    if (now) states.set(id, {...now, ...changes});
  };
  const showQueue = (id: string) =>
    change(id, {queued: (waiting.get(id) ?? []).map(p => p.text)});
  const startNext = (id: string) => {
    const next = waiting.get(id)?.shift();
    showQueue(id);
    change(id, {status: next ? 'working' : 'idle'});
    if (!next) {
      running.delete(id);
      return;
    }
    running.set(id, next);
    const {source, cause, images = [], workItemId = null} = next.options;
    save(
      id,
      'prompt',
      {text: next.text, source, cause, ...(images.length > 0 && {images})},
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
      waiting.set(id, [...(waiting.get(id) ?? []), {text, options, end, fail}]);
    });
    turn.catch(() => {});
    if (running.has(id)) showQueue(id);
    else startNext(id);
    return turn;
  };
  /** Whoever listens is told once the session is read, after `turn` resolves. */
  const finish = (
    id: string,
    stopReason: StopReason | null,
    failure: TurnFailure | null,
  ) => {
    const turn = running.get(id);
    const state = states.get(id);
    if (!state) return;
    const {cause, source, workItemId = null} = turn?.options ?? {};
    const told: Promise<void> = new Promise<void>(resolve =>
      setTimeout(resolve, 0),
    ).then(() => {
      telling.delete(told);
      for (const listener of turnEnds) {
        listener(record(id, state.agentId), workItemId, {
          stopReason,
          failure,
          cause: cause ?? {event: null, byPerson: source === undefined},
        });
      }
    });
    telling.add(told);
    if (stopReason === null) turn?.fail(new Error(failure?.message));
    else turn?.end(stopReason);
    startNext(id);
  };
  const sessionOf = (agentId: string): string => {
    const id = `${agentId}-session`;
    if (!states.has(id)) states.set(id, session(agentId));
    return id;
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
    updateWorkItem: vi
      .fn<WorkItemRepository['updateWorkItem']>()
      .mockImplementation((id, changes) => {
        const found = savedItems.some(i => i.id === id);
        savedItems = savedItems.map(i =>
          i.id === id ? {...i, ...changes} : i,
        );
        return Promise.resolve(found);
      }),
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
    listTaskSessions: vi
      .fn<SessionService['listTaskSessions']>()
      .mockImplementation(id =>
        Promise.resolve([
          {...record(`story-${id}`, null, id), status: 'idle', queued: []},
          ...[...states.values()].filter(s => s.taskId === id),
        ]),
      ),
    // Drops what is queued, then ends the turn, cancelled.
    stop: vi.fn<SessionService['stop']>().mockImplementation(async id => {
      const dropped = waiting.get(id) ?? [];
      waiting.set(id, []);
      for (const {end} of dropped) end('cancelled');
      if (states.get(id)?.status !== 'idle') finish(id, 'cancelled', null);
      showQueue(id);
    }),
    afterTurn: vi.fn<SessionService['afterTurn']>().mockResolvedValue(),
  };
  const agentSessionService = {
    send: vi
      .fn<AgentSessionService['send']>()
      .mockImplementation(async (_task, {id: agentId}, text, options) => {
        const id = sessionOf(agentId);
        const turn = prompt(id, text, options);
        return {session: states.get(id) as SessionState, turn};
      }),
    // Like the real ones: each block as it is now, and no item block
    // without a work item.
    contextBlocks: vi
      .fn<AgentSessionService['contextBlocks']>()
      .mockImplementation((_taskId, about) =>
        Promise.resolve({
          project: '# Project: tukod',
          rules: '# Rules of tukod',
          task: '# Task TUK-12: Sessions',
          item: about ? `# W${about.number} of TUK-12` : '',
        }),
      ),
    clearSession: vi
      .fn<AgentSessionService['clearSession']>()
      .mockResolvedValue(),
  };
  const worktreeService = {
    itemStarted: vi
      .fn<WorktreeService['itemStarted']>()
      .mockResolvedValue(undefined),
    itemStopped: vi
      .fn<WorktreeService['itemStopped']>()
      .mockResolvedValue(undefined),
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
    boardEvents: boardEvents as unknown as BoardEvents,
    locks: locks as unknown as Locks,
  });
  const taskNow = (id = 't1') => tasks.find(t => t.id === id) as TaskRecord;
  return {
    runner,
    board,
    asked,
    taskRepository,
    workItemRepository,
    taskService,
    sessionService,
    agentSessionService,
    worktreeService,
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
    itemNow: (number: number) =>
      savedItems.find(i => i.number === number) as WorkItemRecord,
    /** What agents were sent, in order. */
    sentTexts: () => agentSessionService.send.mock.calls.map(call => call[2]),
    /** Who was sent something, in order. */
    sentTo: () => agentSessionService.send.mock.calls.map(call => call[1].id),
    /** The person, or their answer, starts a turn of the agent's. */
    say: (agentId: string, text: string, options: SendOptions = {}) => {
      void prompt(sessionOf(agentId), text, options);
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

/** Moved to In progress, Build does the work items; then it goes to Review. */
const DO_WORK: Required<Pick<World, 'nodes' | 'wires'>> = {
  nodes: [
    node('moved', 'task_moved'),
    node('into-doing', 'column_is', {columnId: 'doing', which: 'to'}),
    node('do-items', 'do_work_items', {
      agentId: 'build',
      text: 'Do W{item.number}',
    }),
    node('to-review', 'move', {columnId: 'review'}),
  ],
  wires: [
    wire('moved', 'into-doing'),
    wire('into-doing', 'do-items', 'true'),
    wire('do-items', 'to-review'),
  ],
};

/** DO_WORK with more nodes and wires. */
const doWork = (
  nodes: WorkflowNodeRecord[] = [],
  wires: WireRecord[] = [],
): World => ({
  nodes: [...DO_WORK.nodes, ...nodes],
  wires: [...DO_WORK.wires, ...wires],
});

/** Every comment goes to `to`. */
const onComment = (...to: WorkflowNodeRecord[]): World => ({
  nodes: [node('commented', 'comment_added'), ...to],
  wires: to.map(({id}) => wire('commented', id)),
});

/**
 * What a condition decides for an On task moved event with `input`: the
 * board sends "yes" on its true way out and "no" on its false one.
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
      wire(condition.id, 'yes', 'true'),
      wire(condition.id, 'no', 'false'),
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
        node('in-doing', 'column_is', {columnId: 'doing', which: 'in'}),
        send('first', 'First'),
        node('commented', 'comment_added'),
        send('comment', 'Comment'),
        node('moved-b', 'task_moved'),
        send('second', 'Second'),
      ],
      wires: [
        wire('moved-b', 'second'),
        wire('moved-a', 'in-doing'),
        wire('in-doing', 'first', 'true'),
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
        nodes: [node('heard', type), send('tell', 'Heard')],
        wires: [wire('heard', 'tell')],
      });

      await runner.fire('t1', type, {});

      expect(sentTo()).toEqual(['build']);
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
        node('to-doing', 'column_is', {columnId: 'doing', which: 'to'}),
        send('tell', 'Tell'),
        node('created', 'task_created'),
        node('moved-b', 'task_moved'),
        node('by-agent', 'moved_by', {by: 'agent'}),
        send('never', 'Never'),
      ],
      wires: [
        wire('moved-a', 'to-doing'),
        wire('to-doing', 'tell', 'true'),
        wire('moved-b', 'by-agent'),
        wire('by-agent', 'never', 'true'),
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
        node('to-done', 'column_is', {columnId: 'done', which: 'to'}),
      ],
      wires: [wire('before', 'to-done')],
    });

    await runner.fire('t1', 'comment_added', {});
    await runner.checkMove(taskNow(), 'done', 'person');
    await runner.refusals(taskNow(), 'person');
    await runner.commentReaders(taskNow());

    expect(logged).toEqual([]);
  });

  it('ends the chain at a node of a type tukod does not know', async () => {
    const {runner, sentTexts} = setup({
      nodes: [
        node('commented', 'comment_added'),
        {...node('odd', 'clear_session'), type: 'dance'},
        send('after', 'After'),
        send('beside', 'Beside', 'reviewer'),
      ],
      wires: [
        wire('commented', 'odd'),
        wire('odd', 'after'),
        wire('commented', 'beside'),
      ],
    });

    await runner.fire('t1', 'comment_added', {});

    expect(sentTexts()).toEqual([expect.stringMatching(/^Beside/)]);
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
  it('follow a condition out of its true or its false way', async () => {
    const inDoing = node('c', 'column_is', {columnId: 'doing', which: 'in'});

    expect(await decide(inDoing, {}, {task: {columnId: 'doing'}})).toEqual([
      'yes',
    ]);
    expect(await decide(inDoing, {}, {task: {columnId: 'todo'}})).toEqual([
      'no',
    ]);
  });

  it('run a node two wires lead into once for each event, when either or both are true', async () => {
    const {runner, sentTexts} = setup({
      nodes: [
        node('moved', 'task_moved'),
        node('to-done', 'column_is', {columnId: 'done', which: 'to'}),
        node('by-person', 'moved_by', {by: 'person'}),
        send('tell', 'Tell'),
      ],
      wires: [
        wire('moved', 'to-done'),
        wire('moved', 'by-person'),
        wire('to-done', 'tell', 'true'),
        wire('by-person', 'tell', 'true'),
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

  it('go on past conditions in a row only while each is true', async () => {
    const {runner, sentTexts} = setup({
      nodes: [
        node('moved', 'task_moved'),
        node('to-done', 'column_is', {columnId: 'done', which: 'to'}),
        node('by-person', 'moved_by', {by: 'person'}),
        send('tell', 'Tell'),
      ],
      wires: [
        wire('moved', 'to-done'),
        wire('to-done', 'by-person', 'true'),
        wire('by-person', 'tell', 'true'),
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
    const inDoing = node('c', 'column_is', {columnId: 'doing', which: 'in'});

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
      wires: [wire('created', 'go'), wire('go', 'c'), wire('c', 'yes', 'true')],
    });
    await runner.fire('t1', 'task_created', {});
    expect(sentTexts()).toEqual(['yes']);
  });

  it('Column is: where it moves from, or to', async () => {
    const from = node('c', 'column_is', {columnId: 'todo', which: 'from'});
    const to = node('c', 'column_is', {columnId: 'done', which: 'to'});

    expect(await decide(from, {from: 'todo', to: 'doing'})).toEqual(['yes']);
    expect(await decide(from, {from: 'review', to: 'todo'})).toEqual(['no']);
    expect(await decide(from, {from: null, to: 'todo'})).toEqual(['no']);
    expect(await decide(to, {from: 'review', to: 'done'})).toEqual(['yes']);
    expect(await decide(to, {from: 'done', to: 'review'})).toEqual(['no']);
    expect(await decide(to, {})).toEqual(['no']);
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
    const isBuild = node('c', 'agent_is', {agentId: 'build'});

    expect(await decide(isBuild, {agentId: 'build'})).toEqual(['yes']);
    expect(await decide(isBuild, {agentId: 'reviewer'})).toEqual(['no']);
    expect(await decide(isBuild, {})).toEqual(['no']);
    expect(await decide(node('c', 'agent_is'), {agentId: null})).toEqual([
      'no',
    ]);
  });

  describe('Task is', () => {
    const states = ['working', 'idle', 'waiting', 'stuck'] as const;
    /** Which states the task is in, of the four, as `world` has it. */
    const stateIn = async (world: World) => {
      const found: string[] = [];
      for (const state of states) {
        const said = await decide(node('c', 'task_is', {state}), {}, world);
        if (said[0] === 'yes') found.push(state);
      }
      return found;
    };

    it('working while one of its agents is on a turn or has one queued', async () => {
      expect(
        await stateIn({sessions: [session('build', {status: 'working'})]}),
      ).toEqual(['working']);
      expect(
        await stateIn({sessions: [session('build', {queued: ['Next']})]}),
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
    });

    it('stuck when a loop was stopped, or its work items stopped partway', async () => {
      const heldSend = {
        nodeId: 'fix',
        agentId: 'build',
        text: 'Fix it',
        at: '2026-12-02T10:00:00.000Z',
      };

      expect(await stateIn({task: {heldSend}})).toEqual(['stuck']);
      expect(await stateIn({task: {runningNodeId: 'do-items'}})).toEqual([
        'stuck',
      ]);
      expect(
        await stateIn({
          task: {runningNodeId: 'do-items'},
          items: [item(1, {status: 'active'})],
        }),
      ).toEqual(['idle']);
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

  it("Has tag: one of its work items', by its name, whatever its case", async () => {
    const world: World = {
      items: [item(1, {tagIds: ['ui']}), item(2, {tagIds: ['ui', 'db']})],
      tags: [tag('ui', 'UI'), tag('db', 'Database')],
    };
    const has = (name: string) => node('c', 'has_tag', {tag: name});

    expect(await decide(has('database'), {}, world)).toEqual(['yes']);
    expect(await decide(has(' DATABASE '), {}, world)).toEqual(['yes']);
    expect(await decide(has('auth'), {}, world)).toEqual(['no']);
    expect(await decide(has('database'), {}, {tags: world.tags})).toEqual([
      'no',
    ]);
  });

  it('Touches files: a file its changes touch matches the pattern', async () => {
    const world: World = {files: ['src/db/schema.ts', 'docs/notes.md']};
    const touches = (pattern: string) => node('c', 'touches_files', {pattern});

    expect(await decide(touches('src/db/**'), {}, world)).toEqual(['yes']);
    expect(await decide(touches('*.md'), {}, world)).toEqual(['yes']);
    expect(await decide(touches('*.sql'), {}, world)).toEqual(['no']);
    expect(await decide(touches('src/ui/**'), {}, world)).toEqual(['no']);
  });

  it('Touches files: false when its changes can not be read', async () => {
    expect(
      await decide(node('c', 'touches_files', {pattern: '**'}), {}, {}),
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

    it('is false without a column', async () => {
      expect(await decide(node('c', 'column_has_room'))).toEqual(['no']);
    });
  });
});

describe('Send', () => {
  it("fills in the task's and the move's blanks, leaving others as they are", async () => {
    const {runner, sentTexts} = setup({
      nodes: [
        node('moved', 'task_moved'),
        send(
          'tell',
          '{task.key} "{task.title}" went from {from} to {to}, by {by}. {nope} {item.title}',
        ),
      ],
      wires: [wire('moved', 'tell')],
    });

    await runner.moveTask('t1', 'doing', 'person');

    expect(sentTexts()).toEqual([
      'TUK-12 "Sessions" went from To do to In progress, by person. {nope} {item.title}',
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

  it("passes on a comment as the person's words, with its pictures, to answer without changing any files", async () => {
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
        expect.stringMatching(
          /^The person said: Use the keychain\.\n\n.*only answer: don't change any files/,
        ),
        {
          source: {from: 'Workflow', nodeId: 'tell'},
          cause: {event: 'comment_added', byPerson: true},
          images: [shot],
        },
      ],
    ]);
  });

  it('passes on a comment as it is while its work items are being done', async () => {
    const {runner, sentTexts} = setup({
      ...onComment(send('tell', '{comment}')),
      task: {columnId: 'doing', runningNodeId: 'do-items'},
      items: [item(1, {status: 'active'})],
    });

    await runner.fire('t1', 'comment_added', {values: {comment: 'Plurals.'}});

    expect(sentTexts()).toEqual(['Plurals.']);
  });

  it('goes to the agent of the column the task is in, even where a Move before it just put it, or to nobody where the column has none', async () => {
    const world: World = {
      columns: [
        column('todo', 'To do', 'unstarted', 'gray'),
        column('doing', 'In progress', 'started', 'amber', null),
        column('review', 'Review', 'started', 'purple', 'reviewer'),
      ],
      nodes: [
        node('created', 'task_created'),
        sendColumn('before', 'Before'),
        node('go', 'move', {columnId: 'review'}),
        sendColumn('after', 'After'),
      ],
      wires: [
        wire('created', 'before'),
        wire('before', 'go'),
        wire('go', 'after'),
      ],
    };
    const fromTodo = setup(world);
    const fromDoing = setup({...world, task: {columnId: 'doing'}});

    await fromTodo.runner.fire('t1', 'task_created', {});
    await fromDoing.runner.fire('t1', 'task_created', {});

    expect(fromTodo.sentTo()).toEqual(['build', 'reviewer']);
    expect(fromTodo.sentTexts()).toEqual(['Before', 'After']);
    expect(fromDoing.sentTo()).toEqual(['reviewer']);
    expect(fromDoing.sentTexts()).toEqual(['After']);
  });

  it('sends nothing with no text, or to an agent the workflow lacks, and goes on all the same', async () => {
    const {runner, sentTexts, taskNow} = setup({
      nodes: [
        node('created', 'task_created'),
        send('blank', '  '),
        send('ghost', 'Boo', 'ghost'),
        send('nobody', 'Hm', undefined),
        send('last', 'Last'),
      ].map(n =>
        n.id === 'nobody' ? {...n, config: {...n.config, agentId: null}} : n,
      ),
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
      ...onComment(send('a', 'A'), send('b', 'B', 'reviewer')),
      others: [task(2, 'todo')],
    });

    await runner.fire('t1', 'comment_added', {});
    await runner.fire('t1', 'comment_added', {});
    await runner.fire('t2', 'comment_added', {});

    expect(taskNow().sendCounts).toEqual({a: 2, b: 2});
    expect(taskNow('t2').sendCounts).toEqual({a: 1, b: 1});
  });

  it("fills a message's project, rules and task blocks as they are now, asking only when it has them", async () => {
    const {runner, sentTexts, agentSessionService} = setup({
      nodes: [
        node('created', 'task_created'),
        send('full', '{project}|{rules}|{task}|{item}|'),
        send('bare', 'Just {task.key}', 'reviewer'),
      ],
      wires: [wire('created', 'full'), wire('created', 'bare')],
    });

    await runner.fire('t1', 'task_created', {});

    expect(sentTexts()).toEqual([
      '# Project: tukod|# Rules of tukod|# Task TUK-12: Sessions||',
      'Just TUK-12',
    ]);
    expect(agentSessionService.contextBlocks.mock.calls).toEqual([
      ['t1', null],
    ]);
  });
});

describe('naming agents in a comment', () => {
  it("has a Send to the column's agent go to them instead, once each", async () => {
    const {runner, sentTo, sentTexts} = setup(
      onComment(sendColumn('pass', 'Said: {comment}')),
    );

    await runner.fire('t1', 'comment_added', {
      mentions: ['reviewer', 'reviewer'],
      values: {comment: 'And you?'},
    });

    expect(sentTo()).toEqual(['reviewer']);
    expect(sentTexts()[0]).toMatch(/^Said: And you\?/);
  });

  it('tells the ones no Send told, even with nothing in the workflow for comments', async () => {
    const {runner, agentSessionService} = setup(
      onComment(send('tell', 'Said: {comment}')),
    );

    await runner.fire('t1', 'comment_added', {
      mentions: ['build', 'reviewer', 'ghost'],
      values: {comment: 'And you?'},
      images: [shot],
    });

    const [first, second, ...more] = agentSessionService.send.mock.calls;
    expect(more).toEqual([]);
    expect(first?.[1]).toBe(build);
    expect(first?.[2]).toMatch(/^Said: And you\?/);
    expect(second?.[1]).toBe(reviewer);
    for (const part of [
      '# Rules of tukod',
      '# Task TUK-12: Sessions',
      'And you?',
      "only answer: don't change any files",
    ]) {
      expect(second?.[2]).toContain(part);
    }
    expect(second?.[3]).toEqual({
      source: {from: 'Workflow'},
      cause: {event: 'comment_added', byPerson: true},
      images: [shot],
    });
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

describe('Do work items', () => {
  it('has its agent do them one at a time, in order, then goes on to what comes next', async () => {
    const world = setup(DO_WORK);
    const {runner, endTurn, statuses, taskNow, sentTexts} = world;
    runner.listen();

    expect(await runner.moveTask('t1', 'doing', 'person')).toEqual({
      moved: true,
      columnId: 'doing',
      refusal: null,
    });
    expect(statuses()).toEqual(['active', 'todo']);
    expect(taskNow().runningNodeId).toBe('do-items');
    expect(sentTexts()).toEqual(['Do W1']);

    await endTurn('build');
    expect(statuses()).toEqual(['done', 'active']);
    expect(taskNow()).toMatchObject({
      columnId: 'doing',
      runningNodeId: 'do-items',
    });
    expect(sentTexts()).toEqual(['Do W1', 'Do W2']);

    await endTurn('build');
    expect(statuses()).toEqual(['done', 'done']);
    expect(taskNow()).toMatchObject({columnId: 'review', runningNodeId: null});
    expect(sentTexts()).toEqual(['Do W1', 'Do W2']);
    expect(world.story('item_started', 'item_finished', 'moved')).toEqual([
      ['moved', expect.objectContaining({to: 'In progress', by: 'person'})],
      ['item_started', {number: 1, title: 'Item 1', agent: 'Build'}],
      ['item_finished', {number: 1, title: 'Item 1'}],
      ['item_started', {number: 2, title: 'Item 2', agent: 'Build'}],
      ['item_finished', {number: 2, title: 'Item 2'}],
      ['moved', expect.objectContaining({to: 'Review', by: 'workflow'})],
    ]);
  });

  it('sends each as the turn that does it, and ties what is logged to it', async () => {
    const {runner, agentSessionService, sessionService} = setup(DO_WORK);

    await runner.moveTask('t1', 'doing', 'person');

    expect(agentSessionService.send.mock.calls).toEqual([
      [
        expect.objectContaining({id: 't1'}),
        build,
        'Do W1',
        {
          source: {from: 'Workflow', nodeId: 'do-items'},
          workItemId: 'w1',
          cause: {event: 'do_work_items', byPerson: false},
        },
      ],
    ]);
    expect(sessionService.log).toHaveBeenCalledWith(
      'story-t1',
      'item_started',
      expect.anything(),
      'w1',
    );
  });

  it('takes a snapshot before each starts, and one as it stops', async () => {
    const {runner, endTurn, worktreeService, agentSessionService} =
      setup(DO_WORK);
    runner.listen();
    const order: string[] = [];
    worktreeService.itemStarted.mockImplementation(async ({number}) => {
      order.push(`W${number} starts`);
    });
    worktreeService.itemStopped.mockImplementation(async ({number}) => {
      order.push(`W${number} stops`);
    });
    const real = agentSessionService.send.getMockImplementation();
    agentSessionService.send.mockImplementation((...args) => {
      order.push(args[2]);
      return real?.(...args) as ReturnType<AgentSessionService['send']>;
    });

    await runner.moveTask('t1', 'doing', 'person');
    await endTurn('build');
    await endTurn('build');

    expect(order).toEqual([
      'W1 starts',
      'Do W1',
      'W1 stops',
      'W2 starts',
      'Do W2',
      'W2 stops',
    ]);
  });

  it('leaves out the ones already done', async () => {
    const {runner, sentTexts, statuses} = setup({
      ...DO_WORK,
      items: [item(1, {status: 'done'}), item(2), item(3)],
    });

    await runner.moveTask('t1', 'doing', 'person');

    expect(sentTexts()).toEqual(['Do W2']);
    expect(statuses()).toEqual(['done', 'active', 'todo']);
  });

  it('keeps the way it went on in its story, from the step it waited at', async () => {
    const {runner, endTurn, story} = setup({...DO_WORK, items: [item(1)]});
    runner.listen();

    await runner.moveTask('t1', 'doing', 'person');
    await endTurn('build');

    expect(story('workflow_ran')).toEqual([
      [
        'workflow_ran',
        {event: 'task_moved', nodes: ['moved', 'into-doing', 'do-items']},
      ],
      // Moving to Review set off its own.
      ['workflow_ran', {event: 'task_moved', nodes: ['moved', 'into-doing']}],
      ['workflow_ran', {event: 'task_moved', nodes: ['do-items', 'to-review']}],
    ]);
  });

  it('tells its agent what the person asked to change, in the item block or else after the message', async () => {
    const world = (text: string): World => ({
      ...DO_WORK,
      nodes: DO_WORK.nodes.map(n =>
        n.id === 'do-items' ? {...n, config: {agentId: 'build', text}} : n,
      ),
      items: [item(1, {request: 'Name it users'})],
    });
    const plain = setup(world('Do W{item.number}'));
    const block = setup(world('{item}: do it'));

    await plain.runner.moveTask('t1', 'doing', 'person');
    await block.runner.moveTask('t1', 'doing', 'person');

    expect(plain.sentTexts()).toEqual([
      'Do W1\n\nThe person asked for this change to it: Name it users',
    ]);
    expect(block.sentTexts()).toEqual(['# W1 of TUK-12: do it']);
    expect(block.agentSessionService.contextBlocks.mock.calls).toEqual([
      ['t1', expect.objectContaining({id: 'w1', status: 'active'})],
    ]);
  });

  it('is done with a change once it is made, but does the work item again when another was asked for meanwhile', async () => {
    const {runner, endTurn, itemNow, sentTexts, taskNow, workItemRepository} =
      setup({
        ...DO_WORK,
        items: [item(1, {request: 'Name it users'})],
      });
    runner.listen();

    await runner.moveTask('t1', 'doing', 'person');
    await workItemRepository.updateWorkItem('w1', {request: 'Add an index'});
    await endTurn('build');

    expect(itemNow(1)).toMatchObject({
      status: 'active',
      request: 'Add an index',
    });
    expect(sentTexts()).toEqual([
      expect.stringContaining('Name it users'),
      expect.stringContaining('Add an index'),
    ]);

    await endTurn('build');
    expect(itemNow(1)).toMatchObject({status: 'done', request: null});
    expect(taskNow().columnId).toBe('review');
  });

  it('keeps a work item going while its agent waits for an answer', async () => {
    const {runner, asked, endTurn, say, statuses, sentTexts, story} =
      setup(DO_WORK);
    runner.listen();
    await runner.moveTask('t1', 'doing', 'person');

    asked.push(question(1, 'build-session', 'w1'));
    await endTurn('build');
    expect(statuses()).toEqual(['active', 'todo']);
    expect(sentTexts()).toEqual(['Do W1']);
    expect(story('item_finished')).toEqual([]);

    asked.splice(0, 1, question(1, 'build-session', 'w1', true));
    say('build', 'Yes', {workItemId: 'w1'});
    await endTurn('build');
    expect(statuses()).toEqual(['done', 'active']);
    expect(sentTexts()).toEqual(['Do W1', 'Do W2']);
  });

  it('is not held up by a question asked in answer to a comment', async () => {
    const {runner, asked, endTurn, statuses} = setup(DO_WORK);
    runner.listen();
    await runner.moveTask('t1', 'doing', 'person');

    asked.push(question(1, 'build-session', null));
    await endTurn('build');

    expect(statuses()).toEqual(['done', 'active']);
  });

  it('answers a comment between work items, and finishes none by it', async () => {
    const comments = onComment(send('tell', '{comment}'));
    const {runner, endTurn, statuses, sentTexts, sessionService} = setup(
      doWork(comments.nodes, comments.wires),
    );
    runner.listen();
    await runner.moveTask('t1', 'doing', 'person');
    await runner.fire('t1', 'comment_added', {values: {comment: 'Plurals'}});

    await endTurn('build');
    expect(statuses()).toEqual(['done', 'active']);
    expect(sentTexts()).toEqual(['Do W1', 'Plurals', 'Do W2']);
    // The comment's turn ends, and W2's begins.
    await endTurn('build');
    expect(statuses()).toEqual(['done', 'active']);
    expect(sessionService.stop).not.toHaveBeenCalled();
    await endTurn('build');
    expect(statuses()).toEqual(['done', 'done']);
  });

  it("says why it can't start when no move could be refused for it, and does nothing", async () => {
    const world: World = {
      nodes: [
        node('created', 'task_created'),
        node('do-items', 'do_work_items', {agentId: 'build'}),
        send('after', 'After'),
      ],
      wires: [wire('created', 'do-items'), wire('do-items', 'after')],
    };
    const reason = async (changes: World) => {
      const {runner, story, sentTexts, taskNow} = setup({...world, ...changes});
      await runner.fire('t1', 'task_created', {});
      expect(sentTexts()).toEqual([]);
      expect(taskNow().runningNodeId).toBeNull();
      return story('work_refused').map(([, data]) => data);
    };

    expect(await reason({items: []})).toEqual([
      {message: 'It has no work items yet. Add one first.', unready: true},
    ]);
    expect(await reason({questions: [question(1, null, null)]})).toEqual([
      {message: "Q1 isn't answered yet.", unready: true},
    ]);
    expect(
      await reason({
        nodes: world.nodes?.map(n =>
          n.id === 'do-items' ? node('do-items', 'do_work_items') : n,
        ),
      }),
    ).toEqual([{message: 'Do work items has no agent.'}]);
  });

  it('leaves work already going on to go on', async () => {
    const {runner, sentTexts, logged} = setup({
      nodes: [
        node('created', 'task_created'),
        node('do-items', 'do_work_items', {agentId: 'build', text: 'Do it'}),
      ],
      wires: [wire('created', 'do-items')],
      items: [item(1, {status: 'active'}), item(2)],
    });

    await runner.fire('t1', 'task_created', {});

    expect(sentTexts()).toEqual([]);
    expect(logged.map(([type]) => type)).toEqual(['workflow_ran']);
  });

  it('stops at a work item that could not be started, and says so', async () => {
    const {runner, worktreeService, statuses, taskNow, story, sentTexts} =
      setup(DO_WORK);
    worktreeService.itemStarted.mockRejectedValueOnce(new Error('git broke'));

    await runner.moveTask('t1', 'doing', 'person');

    expect(statuses()).toEqual(['todo', 'todo']);
    expect(sentTexts()).toEqual([]);
    // Kept, for the person to try again.
    expect(taskNow().runningNodeId).toBe('do-items');
    expect(story('turn_stuck')).toEqual([
      ['turn_stuck', {agent: 'Build', message: 'git broke'}],
    ]);
  });

  it('stops, saying so, when the workflow lost the step or its agent meanwhile', async () => {
    for (const lose of [
      (board: Workflow) => {
        board.nodes = board.nodes.filter(n => n.id !== 'do-items');
      },
      (board: Workflow) => {
        board.agents = [reviewer];
      },
    ]) {
      const {runner, board, endTurn, statuses, taskNow, story, sentTexts} =
        setup(DO_WORK);
      runner.listen();
      await runner.moveTask('t1', 'doing', 'person');

      lose(board);
      await endTurn('build');

      expect(statuses()).toEqual(['done', 'todo']);
      expect(sentTexts()).toEqual(['Do W1']);
      expect(taskNow().runningNodeId).toBeNull();
      expect(story('turn_stuck')).toEqual([
        [
          'turn_stuck',
          {message: expect.stringContaining('no longer has that step')},
        ],
      ]);
    }
  });
});

describe('loops', () => {
  const world = onComment(send('again', 'Again: {comment}'));
  const text = (n: number) =>
    expect.stringMatching(new RegExp(`^Again: ${n}\n`));
  const comment = async (runner: GraphRunner, times: number, from = 1) => {
    for (let n = from; n < from + times; n += 1) {
      await runner.fire('t1', 'comment_added', {values: {comment: String(n)}});
    }
  };

  it("holds back a Send's sixth send for a task, says so in its story, and sends nothing", async () => {
    vi.useFakeTimers({toFake: ['Date']});
    vi.setSystemTime(new Date('2026-12-02T10:00:00.000Z'));
    const {runner, sentTexts, taskNow, logged, boardEvents} = setup(world);

    await comment(runner, 6);

    expect(sentTexts()).toEqual([1, 2, 3, 4, 5].map(text));
    expect(taskNow().heldSend).toEqual({
      nodeId: 'again',
      agentId: 'build',
      text: text(6),
      event: 'comment_added',
      at: '2026-12-02T10:00:00.000Z',
    });
    expect(taskNow().sendCounts).toEqual({again: 5});
    const ran = [
      'workflow_ran',
      {event: 'comment_added', nodes: ['commented', 'again']},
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
    await comment(runner, 5);

    await runner.personActed('t1');
    expect(taskRepository.updateTask).toHaveBeenLastCalledWith('t1', {
      sendCounts: {},
    });
    await comment(runner, 1, 6);

    expect(sentTexts()).toHaveLength(6);
    expect(sentTexts().at(-1)).toEqual(text(6));
    expect(taskNow().heldSend).toBeNull();
    expect(taskNow().sendCounts).toEqual({again: 1});
  });

  it('has nothing to start again for a task with no counts, or one that is gone', async () => {
    const {runner, taskRepository} = setup(world);

    await runner.personActed('t1');
    await runner.personActed('nope');

    expect(taskRepository.updateTask).not.toHaveBeenCalled();
  });

  it('keep going sends what was held back, counted as the first of five more', async () => {
    const {runner, sentTexts, taskNow, agentSessionService, story} =
      setup(world);
    await comment(runner, 6);
    agentSessionService.send.mockClear();

    expect(await runner.keepGoing('t1')).toBeNull();

    expect(agentSessionService.send.mock.calls).toEqual([
      [
        expect.objectContaining({id: 't1'}),
        build,
        text(6),
        {
          source: {from: 'Workflow', nodeId: 'again'},
          cause: {event: 'comment_added', byPerson: true},
        },
      ],
    ]);
    expect(taskNow().heldSend).toBeNull();
    expect(taskNow().sendCounts).toEqual({again: 1});
    expect(story('kept_going')).toEqual([['kept_going', {agent: 'Build'}]]);
    await comment(runner, 5, 7);
    expect(sentTexts()).toEqual([6, 7, 8, 9, 10].map(text));
    expect(taskNow().heldSend?.text).toEqual(text(11));
  });

  it('holds back the pictures with the text, and keep going sends them', async () => {
    const {runner, taskNow, agentSessionService} = setup(world);
    await comment(runner, 5);
    await runner.fire('t1', 'comment_added', {
      values: {comment: '6'},
      images: [shot],
    });
    expect(taskNow().heldSend?.images).toEqual([shot]);
    agentSessionService.send.mockClear();

    await runner.keepGoing('t1');

    expect(agentSessionService.send.mock.calls[0]?.[3].images).toEqual([shot]);
  });

  it('stop here drops what was held back and sends nothing', async () => {
    const {runner, taskNow, agentSessionService, story} = setup(world);
    await comment(runner, 6);
    agentSessionService.send.mockClear();

    await runner.stopHere('t1');

    expect(taskNow()).toMatchObject({
      columnId: 'todo',
      heldSend: null,
      sendCounts: {},
    });
    expect(agentSessionService.send).not.toHaveBeenCalled();
    expect(story('stopped_here')).toEqual([['stopped_here', {}]]);
  });

  /** Do work items has gone round five times already. */
  const worked: World = {
    ...DO_WORK,
    task: {columnId: 'todo', sendCounts: {'do-items': 5}},
  };

  it('stop a Do work items that went round five times too, and keep going has it go on', async () => {
    const {runner, taskNow, statuses, sentTexts, story} = setup(worked);

    await runner.moveTask('t1', 'doing', 'workflow');

    expect(sentTexts()).toEqual([]);
    expect(statuses()).toEqual(['todo', 'todo']);
    expect(taskNow()).toMatchObject({
      columnId: 'doing',
      runningNodeId: null,
      heldSend: {nodeId: 'do-items', agentId: 'build'},
    });
    expect(story('loop_stopped')).toEqual([
      ['loop_stopped', {agent: 'Build', rounds: 5}],
    ]);

    expect(await runner.keepGoing('t1')).toBeNull();

    expect(sentTexts()).toEqual(['Do W1']);
    expect(statuses()).toEqual(['active', 'todo']);
    expect(taskNow()).toMatchObject({
      runningNodeId: 'do-items',
      heldSend: null,
      sendCounts: {'do-items': 1},
    });
  });

  it('keep going says so, and sends nothing, when the Do work items it stopped at is gone from the workflow', async () => {
    const {runner, board, sentTexts} = setup(worked);
    await runner.moveTask('t1', 'doing', 'workflow');
    board.nodes = board.nodes.filter(n => n.id !== 'do-items');

    expect(await runner.keepGoing('t1')).toBe(
      'The workflow no longer has the step it stopped at. Move the task instead.',
    );
    expect(sentTexts()).toEqual([]);
  });
});

describe('keep going', () => {
  it('has the work item that stopped done again', async () => {
    const {runner, endTurn, statuses, sentTexts, taskNow} = setup(DO_WORK);
    runner.listen();
    await runner.moveTask('t1', 'doing', 'person');
    await endTurn('build', 'refusal');
    expect(statuses()).toEqual(['todo', 'todo']);

    expect(await runner.keepGoing('t1')).toBeNull();

    expect(statuses()).toEqual(['active', 'todo']);
    expect(sentTexts()).toEqual(['Do W1', 'Do W1']);
    expect(taskNow().runningNodeId).toBe('do-items');
  });

  it("says why the work can't go on", async () => {
    const {runner, sentTexts} = setup({
      ...DO_WORK,
      task: {columnId: 'doing', runningNodeId: 'do-items'},
      questions: [question(1, null, null)],
    });

    expect(await runner.keepGoing('t1')).toBe("Q1 isn't answered yet.");
    expect(sentTexts()).toEqual([]);
  });

  it('does nothing when nothing stopped, or while a work item is being done', async () => {
    const idle = setup(DO_WORK);
    const busy = setup({
      ...DO_WORK,
      task: {columnId: 'doing', runningNodeId: 'do-items'},
      items: [item(1, {status: 'active'})],
    });

    for (const {runner, sentTexts, taskRepository, logged} of [idle, busy]) {
      expect(await runner.keepGoing('t1')).toBeNull();
      await runner.stopHere('t1');
      expect(sentTexts()).toEqual([]);
      expect(taskRepository.updateTask).not.toHaveBeenCalled();
      expect(logged).toEqual([]);
    }
  });

  it('says so when the workflow no longer has the step, or the agent, it stopped at', async () => {
    const heldSend = {
      nodeId: 'fix',
      agentId: 'ghost',
      text: 'Fix it',
      at: '2026-12-02T10:00:00.000Z',
    };
    const step = setup({task: {columnId: 'doing', runningNodeId: 'gone'}});
    const noAgent = setup({task: {heldSend}});

    expect(await step.runner.keepGoing('t1')).toBe(
      'The workflow no longer has the step it stopped at. Move the task instead.',
    );
    expect(step.taskNow().runningNodeId).toBeNull();
    expect(await noAgent.runner.keepGoing('t1')).toBe(
      'The workflow no longer has the agent it was for. Move the task instead.',
    );
    expect(noAgent.sentTexts()).toEqual([]);
  });

  it('says why for a task approved or cancelled, and refuses one that is gone', async () => {
    const runningNodeId = 'do-items';
    const approved = setup({task: {runningNodeId, approvedAt: new Date(0)}});
    const cancelled = setup({task: {runningNodeId, cancelledAt: new Date(0)}});

    expect(await approved.runner.keepGoing('t1')).toBe(
      "It's approved, and its folder is gone.",
    );
    expect(await cancelled.runner.keepGoing('t1')).toBe(
      "It's cancelled. Restore it first.",
    );
    await expect(approved.runner.keepGoing('nope')).rejects.toThrow(
      TaskNotFoundError,
    );
  });
});

describe('stop here', () => {
  it('leaves the task where it is, with its work items still to do', async () => {
    const {runner, taskNow, statuses, story} = setup({
      ...DO_WORK,
      task: {
        columnId: 'doing',
        runningNodeId: 'do-items',
        sendCounts: {'do-items': 1},
      },
    });

    await runner.stopHere('t1');

    expect(taskNow()).toMatchObject({
      columnId: 'doing',
      runningNodeId: null,
      sendCounts: {},
    });
    expect(statuses()).toEqual(['todo', 'todo']);
    expect(story('stopped_here')).toHaveLength(1);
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
        node('to-done', 'column_is', {columnId: 'done', which: 'to'}),
        node('no', 'refuse', {reason: 'Tests first.'}),
        ...toldOnMove,
      ],
      wires: [
        wire('before', 'to-done'),
        wire('to-done', 'no', 'true'),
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

  it('refuses for the workflow when the Refuse gives no reason', async () => {
    const {runner} = setup({
      nodes: [
        node('before', 'before_task_moved'),
        node('no', 'refuse', {reason: ' '}),
      ],
      wires: [wire('before', 'no')],
    });

    expect((await runner.moveTask('t1', 'done', 'person')).refusal).toBe(
      'The workflow refused it.',
    );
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

  it('is refused where work would start, saying why, while the task is not ready for it', async () => {
    const refusal = async (world: World, to = 'doing') => {
      const {runner, taskNow, sentTexts} = setup({...DO_WORK, ...world});
      const outcome = await runner.moveTask('t1', to, 'person');
      expect(taskNow().columnId).toBe(outcome.moved ? to : 'todo');
      expect(sentTexts()).toEqual([]);
      return outcome.refusal;
    };
    const open = (count: number) =>
      Array.from({length: count}, (_, n) => question(n + 1, null, null));

    expect(await refusal({items: []})).toBe(
      'It has no work items yet. Add one first.',
    );
    expect(await refusal({questions: open(1)})).toBe("Q1 isn't answered yet.");
    expect(await refusal({questions: open(2)})).toBe(
      "Q1 and Q2 aren't answered yet.",
    );
    expect(
      await refusal({
        questions: [...open(3), question(4, null, null, true)],
      }),
    ).toBe("Q1, Q2 and Q3 aren't answered yet.");
    expect(await refusal({items: [item(1, {status: 'done'})]})).toBe(
      'Nothing is left to do: all its work items are done. Add one, or ask for changes to one, first.',
    );
    // Elsewhere no work starts, so it may go.
    expect(await refusal({items: []}, 'review')).toBeNull();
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

  it('back to To do stops its agent and its work item, keeping the changes, and starting again does what is left', async () => {
    const {
      runner,
      endTurn,
      statuses,
      taskNow,
      sentTexts,
      story,
      sessionService,
      worktreeService,
    } = setup(
      doWork(
        [node('stuck', 'session_stuck'), send('help', 'Stuck', 'reviewer')],
        [wire('stuck', 'help')],
      ),
    );
    runner.listen();
    await runner.moveTask('t1', 'doing', 'person');
    await endTurn('build');
    expect(statuses()).toEqual(['done', 'active']);
    worktreeService.itemStopped.mockClear();

    await runner.moveTask('t1', 'todo', 'person');
    await settle();

    expect(sessionService.stop.mock.calls).toEqual([['build-session']]);
    expect(worktreeService.itemStopped.mock.calls).toEqual([
      [expect.objectContaining({id: 'w2'})],
    ]);
    expect(statuses()).toEqual(['done', 'todo']);
    expect(taskNow()).toMatchObject({columnId: 'todo', runningNodeId: null});
    // Stopped by the move, not by itself or by the person.
    expect(story('work_stopped', 'turn_stuck')).toEqual([]);

    await runner.moveTask('t1', 'doing', 'person');
    await endTurn('build');
    expect(sentTexts()).toEqual(['Do W1', 'Do W2', 'Do W2']);
    expect(taskNow().columnId).toBe('review');
  });

  it('out of a column where its work goes on stops the work too', async () => {
    const {runner, statuses, taskNow, sessionService} = setup(DO_WORK);
    runner.listen();
    await runner.moveTask('t1', 'doing', 'person');

    await runner.moveTask('t1', 'review', 'person');

    expect(sessionService.stop).toHaveBeenCalledWith('build-session');
    expect(statuses()).toEqual(['todo', 'todo']);
    expect(taskNow()).toMatchObject({columnId: 'review', runningNodeId: null});
  });

  it('leaves an agent answering a comment alone, unless it goes to a column not started', async () => {
    const {runner, say, sessionService} = setup({task: {columnId: 'doing'}});
    say('build', 'Hello');

    await runner.moveTask('t1', 'review', 'person');
    expect(sessionService.stop).not.toHaveBeenCalled();
    await runner.moveTask('t1', 'todo', 'person');
    expect(sessionService.stop.mock.calls).toEqual([['build-session']]);
  });

  it('lets go of a send held back, unless the workflow moved it', async () => {
    const heldSend = {
      nodeId: 'fix',
      agentId: 'build',
      text: 'Fix it',
      at: '2026-12-02T10:00:00.000Z',
    };
    for (const [by, left] of [
      ['person', null],
      ['agent', null],
      ['workflow', heldSend],
    ] as const) {
      const {runner, taskNow} = setup({task: {heldSend}});
      await runner.moveTask('t1', 'review', by);
      expect(taskNow().heldSend).toEqual(left);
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
      node('to-done', 'column_is', {columnId: 'done', which: 'to'}),
      node('next', 'move', {columnId: 'doing', ...move}),
    ],
    wires: [wire('moved', 'to-done'), wire('to-done', 'next', 'true')],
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
        node('to-doing', 'column_is', {columnId: 'doing', which: 'to'}),
        node('away', 'move', {columnId: 'review'}),
        node('back', 'move', {columnId: 'doing'}),
      ],
      wires: [
        wire('moved', 'to-doing'),
        wire('to-doing', 'away', 'true'),
        wire('to-doing', 'back', 'false'),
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
      node('to-done', 'column_is', {columnId: 'done', which: 'to'}),
      node('no', 'refuse', {reason: 'Not yet.'}),
      send('tell', 'Never'),
      node('away', 'move', {columnId: 'review', target: 'this'}),
    ],
    wires: [
      wire('before', 'to-done'),
      wire('to-done', 'no', 'true'),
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
      wires: [wire('before', 'by-agent'), wire('by-agent', 'no', 'true')],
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
        node('to-doing', 'column_is', {columnId: 'doing', which: 'to'}),
      ],
      wires: [
        ...(world.wires ?? []),
        wire('before', 'to-doing'),
        wire('to-doing', 'no', 'true'),
      ],
    });

    expect(await runner.refusals(taskNow(), 'person')).toEqual({
      todo: null,
      doing: null,
      review: null,
      done: 'Not yet.',
    });
  });

  it('say so for columns where work would start on a task not ready for it, and for all of them once it is closed', async () => {
    const empty = setup({...DO_WORK, items: []});
    const approved = setup({task: {approvedAt: new Date(0)}});
    const gone = "It's approved, and its folder is gone.";

    expect(await empty.runner.refusals(empty.taskNow(), 'person')).toEqual({
      todo: null,
      doing: 'It has no work items yet. Add one first.',
      review: null,
      done: null,
    });
    expect(
      await approved.runner.refusals(approved.taskNow(), 'person'),
    ).toEqual({todo: null, doing: gone, review: gone, done: gone});
  });

  it('refuse nothing without a workflow', async () => {
    const {runner, taskNow} = setup({noBoard: true});

    expect(await runner.checkMove(taskNow(), 'done', 'person')).toBeNull();
    expect(await runner.refusals(taskNow(), 'person')).toEqual({});
    expect(await runner.commentReaders(taskNow())).toEqual([]);
  });

  it('never run a Send or a Move after Before task moved, even for a real move', async () => {
    const {runner, taskNow, agentSessionService} = setup(world);

    await runner.moveTask('t1', 'todo', 'person');

    expect(taskNow().columnId).toBe('todo');
    expect(agentSessionService.send).not.toHaveBeenCalled();
  });

  it('say who a comment would go to where the task is now, without sending it', async () => {
    const readers = async (world: World, changes: Partial<TaskRecord>) => {
      const {runner, taskNow, sentTexts, taskRepository} = setup({
        ...world,
        task: changes,
      });
      const names = (await runner.commentReaders(taskNow())).map(a => a.name);
      expect(sentTexts()).toEqual([]);
      expect(taskRepository.updateTask).not.toHaveBeenCalled();
      return names;
    };
    const toColumn = onComment(sendColumn('pass', '{comment}'));
    const toBoth = onComment(
      send('two', '{comment}', 'reviewer'),
      send('one', '{comment}'),
    );
    const onlyInReview: World = {
      nodes: [
        node('commented', 'comment_added'),
        node('in-review', 'column_is', {columnId: 'review', which: 'in'}),
        send('tell', '{comment}', 'reviewer'),
      ],
      wires: [
        wire('commented', 'in-review'),
        wire('in-review', 'tell', 'true'),
      ],
    };

    /** The Send comes once the work items are done, so not with the comment. */
    const afterWork: World = {
      nodes: [
        node('commented', 'comment_added'),
        node('do-items', 'do_work_items', {agentId: 'build'}),
        send('tell', 'Done', 'reviewer'),
      ],
      wires: [wire('commented', 'do-items'), wire('do-items', 'tell')],
    };

    expect(await readers(afterWork, {})).toEqual([]);
    expect(await readers(toColumn, {columnId: 'todo'})).toEqual(['Build']);
    expect(await readers(toColumn, {columnId: 'review'})).toEqual(['Reviewer']);
    expect(await readers(toBoth, {})).toEqual(['Build', 'Reviewer']);
    expect(await readers(onlyInReview, {columnId: 'todo'})).toEqual([]);
    expect(await readers(onlyInReview, {columnId: 'review'})).toEqual([
      'Reviewer',
    ]);
    expect(await readers(toColumn, {approvedAt: new Date(0)})).toEqual([]);
    expect(await readers(toColumn, {cancelledAt: new Date(0)})).toEqual([]);
  });
});

describe('starting work', () => {
  it('moves the task to the first column where its work items are done', async () => {
    const {runner, sentTexts, story} = setup(DO_WORK);

    expect(await runner.startWork('t1')).toEqual({
      moved: true,
      columnId: 'doing',
      refusal: null,
    });
    expect(sentTexts()).toEqual(['Do W1']);
    expect(story('moved')).toEqual([
      ['moved', expect.objectContaining({by: 'person'})],
    ]);
  });

  it('starts it where the task is, when work is done there', async () => {
    const {runner, sentTexts, story} = setup({
      ...DO_WORK,
      task: {columnId: 'doing'},
    });

    expect(await runner.startWork('t1')).toEqual({
      moved: false,
      columnId: 'doing',
      refusal: null,
    });
    expect(sentTexts()).toEqual(['Do W1']);
    expect(story('moved')).toEqual([]);
  });

  it('starts it where the task is, even when an earlier column has work done too', async () => {
    const {runner, sentTexts, taskNow} = setup({
      ...doWork(
        [
          node('into-review', 'column_is', {columnId: 'review', which: 'to'}),
          node('fix-items', 'do_work_items', {
            agentId: 'reviewer',
            text: 'Fix W{item.number}',
          }),
        ],
        [
          wire('moved', 'into-review'),
          wire('into-review', 'fix-items', 'true'),
        ],
      ),
      task: {columnId: 'review'},
    });

    expect(await runner.startWork('t1')).toEqual({
      moved: false,
      columnId: 'review',
      refusal: null,
    });
    expect(taskNow().columnId).toBe('review');
    expect(sentTexts()).toEqual(['Fix W1']);
  });

  it('leaves work already going on to come to them, wherever the task is', async () => {
    for (const columnId of ['doing', 'review']) {
      const {runner, sentTexts, taskNow} = setup({
        ...DO_WORK,
        task: {columnId, runningNodeId: 'do-items'},
        items: [item(1, {status: 'active'}), item(2)],
      });

      expect(await runner.startWork('t1')).toEqual({
        moved: false,
        columnId,
        refusal: null,
      });
      expect(taskNow().columnId).toBe(columnId);
      expect(sentTexts()).toEqual([]);
    }
  });

  it("says why it can't", async () => {
    const outcome = (world: World) => setup(world).runner.startWork('t1');
    const question1 = {questions: [question(1, null, null)]};

    expect(await outcome({...DO_WORK, ...question1})).toEqual({
      moved: false,
      columnId: 'todo',
      refusal: "Q1 isn't answered yet.",
    });
    expect(
      await outcome({...DO_WORK, ...question1, task: {columnId: 'doing'}}),
    ).toEqual({
      moved: false,
      columnId: 'doing',
      refusal: "Q1 isn't answered yet.",
    });
    expect(
      await outcome({
        ...DO_WORK,
        task: {columnId: 'doing', cancelledAt: new Date(0)},
      }),
    ).toEqual({
      moved: false,
      columnId: 'doing',
      refusal: "It's cancelled. Restore it first.",
    });
    for (const world of [{}, {noBoard: true}]) {
      expect(await outcome(world)).toEqual({
        moved: false,
        columnId: 'todo',
        refusal: 'No column of the workflow has work items done.',
      });
    }
  });
});

describe('turns', () => {
  /** Reviewer hears how agents' turns end; Build is told of comments. */
  const world: World = {
    nodes: [
      node('created', 'task_created'),
      send('go', 'Go'),
      node('commented', 'comment_added'),
      send('pass', '{comment}'),
      node('finished', 'session_finished', {agentId: 'build'}),
      send('done', 'Finished: {reply} | {agent}', 'reviewer'),
      node('stuck', 'session_stuck'),
      send('help', 'Stuck: {reason} | {agent}', 'reviewer'),
    ],
    wires: [
      wire('created', 'go'),
      wire('commented', 'pass'),
      wire('finished', 'done'),
      wire('stuck', 'help'),
    ],
  };
  const exited: TurnFailure = {
    reason: 'agent_exited',
    message: 'The agent exited.',
  };

  it('a turn that did what a Send said sets off On session finished, with its last message as the reply', async () => {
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

  it("answering a comment, the person's own message, or a work item does not", async () => {
    const {runner, endTurn, say, sentTexts} = setup({
      nodes: [...DO_WORK.nodes, ...(world.nodes ?? []).slice(2)],
      wires: [...DO_WORK.wires, ...(world.wires ?? []).slice(1)],
      items: [item(1)],
    });
    runner.listen();

    await runner.fire('t1', 'comment_added', {values: {comment: 'Hm'}});
    await endTurn('build');
    say('build', 'Hello');
    await endTurn('build');
    await runner.moveTask('t1', 'doing', 'person');
    await endTurn('build');

    expect(sentTexts()).toEqual([expect.stringMatching(/^Hm/), 'Do W1']);
  });

  it('a turn that did a work item no longer being done does not either', async () => {
    const {runner, endTurn, sentTexts, workItemRepository} = setup({
      nodes: [...DO_WORK.nodes, ...(world.nodes ?? []).slice(4)],
      wires: [...DO_WORK.wires, ...(world.wires ?? []).slice(2)],
    });
    runner.listen();
    await runner.moveTask('t1', 'doing', 'person');

    await workItemRepository.updateWorkItem('w1', {status: 'done'});
    await endTurn('build');

    expect(sentTexts()).toEqual(['Do W1']);
  });

  it('a turn that ends while a question of its session is open sets off nothing', async () => {
    const {runner, asked, endTurn, sentTexts} = setup(world);
    runner.listen();
    await runner.fire('t1', 'task_created', {});

    asked.push(question(1, 'build-session', null));
    await endTurn('build');
    expect(sentTexts()).toEqual(['Go']);

    // Another session's question doesn't hold it up.
    await runner.fire('t1', 'task_created', {});
    asked.splice(0, 1, question(1, 'reviewer-session', null));
    await endTurn('build');
    expect(sentTexts()).toHaveLength(3);
  });

  it('a turn that fails or ends short logs that the agent got stuck, and sets off On session stuck', async () => {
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
        ['turn_stuck', {agent: 'Build', message}],
      ]);
      expect(sentTexts()).toEqual(['Go', `Stuck: ${message} | Build`]);
      expect(boardEvents.changed).toHaveBeenCalledWith('t1');
    }
  });

  it('what a stuck agent was told is kept, with its pictures, and keep going tells it again', async () => {
    vi.useFakeTimers({toFake: ['Date']});
    vi.setSystemTime(new Date('2026-12-02T10:00:00.000Z'));
    const {runner, endTurn, taskNow, agentSessionService} = setup({
      ...onComment(send('pass', '{comment}')),
      task: {columnId: 'doing'},
    });
    runner.listen();
    await runner.fire('t1', 'comment_added', {
      values: {comment: 'Like this'},
      images: [shot],
    });

    await endTurn('build', null, {failure: exited});

    expect(taskNow().heldSend).toEqual({
      nodeId: 'pass',
      agentId: 'build',
      text: expect.stringMatching(/^Like this\n/),
      images: [shot],
      event: 'comment_added',
      at: '2026-12-02T10:00:00.000Z',
    });

    expect(await runner.keepGoing('t1')).toBeNull();
    const [first, again] = agentSessionService.send.mock.calls;
    expect(again?.slice(1)).toEqual(first?.slice(1));
    expect(taskNow().heldSend).toBeNull();
  });

  it('what a stopped agent was told is kept too, but sets off no On session stuck', async () => {
    const {runner, endTurn, taskNow, sentTexts, story} = setup(world);
    runner.listen();
    await runner.fire('t1', 'task_created', {});

    await endTurn('build', 'cancelled');

    expect(taskNow().heldSend).toMatchObject({
      nodeId: 'go',
      agentId: 'build',
      text: 'Go',
    });
    expect(story('turn_stuck', 'work_stopped')).toEqual([
      ['work_stopped', {agent: 'Build', message: 'Build was stopped.'}],
    ]);
    expect(sentTexts()).toEqual(['Go']);
  });

  it("the person's own message failing is theirs to send again", async () => {
    const {runner, say, endTurn, taskNow, story} = setup(world);
    runner.listen();
    say('build', 'Hello');

    await endTurn('build', null, {failure: exited});

    expect(taskNow().heldSend).toBeNull();
    expect(story('turn_stuck', 'work_stopped')).toEqual([]);
  });

  it('a work item whose agent got stuck goes back to do, for the person to try again', async () => {
    const {runner, endTurn, statuses, taskNow, story, worktreeService} =
      setup(DO_WORK);
    runner.listen();
    await runner.moveTask('t1', 'doing', 'person');

    await endTurn('build', null, {failure: exited});

    expect(statuses()).toEqual(['todo', 'todo']);
    expect(worktreeService.itemStopped.mock.calls).toEqual([
      [expect.objectContaining({id: 'w1'})],
    ]);
    expect(taskNow()).toMatchObject({
      columnId: 'doing',
      runningNodeId: 'do-items',
      heldSend: null,
    });
    expect(story('turn_stuck', 'work_stopped', 'item_finished')).toEqual([
      ['turn_stuck', {agent: 'Build', message: 'The agent exited.'}],
    ]);
  });

  it('a work item stopped by the person goes back to do, and its story says so once', async () => {
    const {runner, sessionService, statuses, taskNow, story} = setup(DO_WORK);
    runner.listen();
    await runner.moveTask('t1', 'doing', 'person');

    await sessionService.stop('build-session');
    await settle();

    expect(statuses()).toEqual(['todo', 'todo']);
    expect(taskNow().runningNodeId).toBe('do-items');
    expect(story('turn_stuck', 'work_stopped')).toEqual([
      ['work_stopped', {agent: 'Build', message: 'Build was stopped.'}],
    ]);
  });

  it('a work item still queued when the person stops the agent goes back to do too', async () => {
    const {runner, say, sessionService, statuses, story} = setup(DO_WORK);
    runner.listen();
    say('build', 'Hello');
    await runner.moveTask('t1', 'doing', 'person');
    expect(statuses()).toEqual(['active', 'todo']);

    await sessionService.stop('build-session');
    await settle();

    expect(statuses()).toEqual(['todo', 'todo']);
    expect(story('turn_stuck', 'work_stopped')).toEqual([
      ['work_stopped', {agent: 'Build', message: 'Build was stopped.'}],
    ]);
  });

  it("a turn of a task's story, of a project's chat, or of a task that is gone, sets off nothing", async () => {
    const {runner, turnEnds, sentTexts, logged, locks} = setup(world);
    runner.listen();
    const end = {
      stopReason: 'refusal',
      failure: null,
      cause: {event: 'task_created', byPerson: false},
    } as const;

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
    const {runner, say, sessionService, endTurn, worktreeService, statuses} =
      setup(DO_WORK);
    runner.listen();
    await runner.moveTask('t1', 'doing', 'person');
    let snapshotted = () => {};
    worktreeService.itemStopped.mockImplementationOnce(
      () =>
        new Promise<void>(resolve => {
          snapshotted = resolve;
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
    expect(statuses()).toEqual(['done', 'active']);
    say('reviewer', 'Hello');
    await runner.settle();
  });

  it('settles though handling one failed', async () => {
    const {runner, endTurn, worktreeService} = setup(DO_WORK);
    runner.listen();
    await runner.moveTask('t1', 'doing', 'person');
    worktreeService.itemStopped.mockRejectedValueOnce(new Error('git broke'));

    await endTurn('build');

    await expect(runner.settle()).resolves.toBeUndefined();
  });

  it('stops listening when told', async () => {
    const {runner, turnEnds} = setup(world);
    const stop = runner.listen();
    expect(turnEnds.size).toBe(1);

    stop();

    expect(turnEnds.size).toBe(0);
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
    const {runner, asked, say, endTurn, taskNow} = setup();
    runner.listen();
    say('build', 'Put this in review');
    say('reviewer', 'Hello');
    runner.moveAfterTurn('build-session', {taskId: 't1', toColumnId: 'review'});

    await endTurn('reviewer');
    asked.push(question(1, 'build-session', null));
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
    const {runner, say, endTurn, statuses, sentTexts} = setup(DO_WORK);
    runner.listen();
    say('build', 'Start it');
    runner.moveAfterTurn('build-session', {taskId: 't1', toColumnId: 'doing'});

    await endTurn('build');

    expect(statuses()).toEqual(['active', 'todo']);
    expect(sentTexts()).toEqual(['Do W1']);
  });

  it('comes once its work item is done, and the ones after it wait', async () => {
    const {runner, endTurn, statuses, taskNow, sentTexts} = setup(DO_WORK);
    runner.listen();
    await runner.moveTask('t1', 'doing', 'person');
    runner.moveAfterTurn('build-session', {taskId: 't1', toColumnId: 'review'});

    await endTurn('build');

    expect(taskNow()).toMatchObject({columnId: 'review', runningNodeId: null});
    expect(statuses()).toEqual(['done', 'todo']);
    expect(sentTexts()).toEqual(['Do W1']);
  });

  it('goes on with the work when it is refused', async () => {
    const {runner, endTurn, statuses, taskNow, story} = setup(
      doWork(
        [
          node('before', 'before_task_moved'),
          node('by-agent', 'moved_by', {by: 'agent'}),
          node('no', 'refuse', {reason: 'Only the person.'}),
        ],
        [wire('before', 'by-agent'), wire('by-agent', 'no', 'true')],
      ),
    );
    runner.listen();
    await runner.moveTask('t1', 'doing', 'person');
    runner.moveAfterTurn('build-session', {taskId: 't1', toColumnId: 'review'});

    await endTurn('build');

    expect(taskNow().columnId).toBe('doing');
    expect(statuses()).toEqual(['done', 'active']);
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

  it('into another column where work is done has the next work item done there, once', async () => {
    const {runner, endTurn, statuses, taskNow, sentTexts} = setup(
      doWork(
        [
          node('into-review', 'column_is', {columnId: 'review', which: 'to'}),
          node('fix-items', 'do_work_items', {
            agentId: 'reviewer',
            text: 'Fix W{item.number}',
          }),
        ],
        [
          wire('moved', 'into-review'),
          wire('into-review', 'fix-items', 'true'),
        ],
      ),
    );
    runner.listen();
    await runner.moveTask('t1', 'doing', 'person');
    runner.moveAfterTurn('build-session', {taskId: 't1', toColumnId: 'review'});

    await endTurn('build');

    expect(taskNow()).toMatchObject({
      columnId: 'review',
      runningNodeId: 'fix-items',
    });
    expect(statuses()).toEqual(['done', 'active']);
    expect(sentTexts()).toEqual(['Do W1', 'Fix W2']);
  });
});

describe('halt', () => {
  it("stops the task's agents and its work item, which goes back to do", async () => {
    const {
      runner,
      say,
      statuses,
      taskNow,
      sessionService,
      worktreeService,
      story,
    } = setup({
      ...DO_WORK,
      sessions: [
        session('idle'),
        session('else', {taskId: 't2', status: 'working'}),
      ],
    });
    runner.listen();
    say('reviewer', 'Hello');
    await runner.moveTask('t1', 'doing', 'person');

    await runner.halt('t1');
    await settle();

    expect(sessionService.stop.mock.calls.map(([id]) => id).sort()).toEqual([
      'build-session',
      'reviewer-session',
    ]);
    expect(
      sessionService.afterTurn.mock.calls.map(([id]) => id).sort(),
    ).toEqual(['build-session', 'reviewer-session']);
    expect(worktreeService.itemStopped).toHaveBeenCalledOnce();
    expect(statuses()).toEqual(['todo', 'todo']);
    expect(taskNow()).toMatchObject({
      columnId: 'doing',
      runningNodeId: null,
      heldSend: null,
    });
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

  it('goes on though the snapshot can not be taken', async () => {
    const {runner, statuses, worktreeService} = setup(DO_WORK);
    await runner.moveTask('t1', 'doing', 'person');
    worktreeService.itemStopped.mockRejectedValueOnce(new Error('git broke'));

    await runner.halt('t1');

    expect(statuses()).toEqual(['todo', 'todo']);
  });
});

describe('approving', () => {
  /** Moved to Done, Build hands the work over. */
  const handOver: World = {
    task: {columnId: 'review'},
    items: [item(1, {status: 'done'})],
    nodes: [
      node('moved', 'task_moved'),
      node('into-done', 'column_is', {columnId: 'done', which: 'to'}),
      send('hand-over', 'Hand it over'),
    ],
    wires: [wire('moved', 'into-done'), wire('into-done', 'hand-over', 'true')],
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
    const heldSend = {
      nodeId: 'hand-over',
      agentId: 'build',
      text: 'Hand it over',
      at: '2026-12-02T10:00:00.000Z',
    };
    for (const world of [
      {questions: [question(1, null, null)]},
      {sessions: [session('reviewer', {status: 'working'})]},
      {sessions: [session('reviewer', {queued: ['Next']})]},
      {task: {heldSend}},
    ] satisfies World[]) {
      const {runner, taskService, story} = setup(world);
      await runner.moveTask('t1', 'done', 'workflow');
      expect(taskService.approveTask).not.toHaveBeenCalled();
      expect(story('would_lose')).toEqual([]);
    }
  });

  it('waits when its agent got stuck handing it over, until keep going has it done', async () => {
    const {runner, endTurn, taskService} = setup(handOver);
    runner.listen();
    await runner.moveTask('t1', 'done', 'person');

    await endTurn('build', 'refusal');
    expect(taskService.approveTask).not.toHaveBeenCalled();
    await runner.keepGoing('t1');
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
  const working: World = {
    ...DO_WORK,
    task: {columnId: 'doing', runningNodeId: 'do-items'},
    items: [item(1, {status: 'done'}), item(2, {status: 'active'})],
  };

  it('stops a work item that was being done, for the person to try again', async () => {
    const {runner, statuses, taskNow, story, worktreeService, sentTexts} =
      setup(working);

    await runner.recover();

    expect(statuses()).toEqual(['done', 'todo']);
    expect(worktreeService.itemStopped.mock.calls).toEqual([
      [expect.objectContaining({id: 'w2'})],
    ]);
    expect(taskNow().runningNodeId).toBe('do-items');
    expect(story('turn_stuck')).toEqual([
      ['turn_stuck', {message: 'tukod was closed while W2 was being done.'}],
    ]);
    expect(sentTexts()).toEqual([]);

    await runner.keepGoing('t1');
    expect(sentTexts()).toEqual(['Do W2']);
  });

  it('leaves one that waits on an answer, and finishes it once it is answered', async () => {
    const {runner, asked, say, endTurn, statuses, logged, taskNow} = setup({
      ...working,
      questions: [question(1, 'build-session', 'w2')],
    });
    runner.listen();

    await runner.recover();
    expect(statuses()).toEqual(['done', 'active']);
    expect(logged).toEqual([]);

    asked.splice(0, 1, question(1, 'build-session', 'w2', true));
    say('build', 'Yes', {workItemId: 'w2'});
    await endTurn('build');
    expect(statuses()).toEqual(['done', 'done']);
    expect(taskNow().columnId).toBe('review');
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
