import type {
  ColumnCategory,
  ColumnRecord,
  FactRecord,
  FactRepository,
  HeldSend,
  ProjectRecord,
  ProjectRepository,
  QuestionRecord,
  QuestionRepository,
  SessionEventRecord,
  TaskRepository,
  TestCaseRecord,
  TestCaseRepository,
  WorkflowAgentRecord,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import {describe, expect, it, vi} from 'vite-plus/test';
import type {CodingAgentService} from '../agents/coding-agent.service';
import {ProjectNotFoundError} from '../projects/project.errors';
import type {TurnCause} from '../sessions/live-session';
import {SessionNotFoundError} from '../sessions/session.errors';
import type {
  SessionService,
  SessionState,
  StatusListener,
} from '../sessions/session.service';
import {TaskNotFoundError} from '../tasks/task.errors';
import type {TaskService} from '../tasks/task.service';
import type {TaskState} from '../tasks/task-state';
import {WorkItemNotFoundError} from '../tasks/work-item.errors';
import type {WorkItemService} from '../tasks/work-item.service';
import type {WorktreeService} from '../tasks/worktree.service';
import {WorkflowNotFoundError} from '../workflows/workflow.errors';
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
import {
  actsAlone,
  BoardService,
  type BoardTask,
  mentionsIn,
} from './board.service';
import type {GraphRunner, MoveOutcome} from './graph-runner';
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
  workflowId: 'flow',
  ...stamped,
};

const task = (number: number, changes: Partial<TaskState> = {}): TaskState => ({
  id: `t${number}`,
  projectId: 'p1',
  number,
  title: `Task ${number}`,
  overview: '',
  scope: [],
  leftOut: '',
  type: 'feat',
  cancelledAt: null,
  worktreePath: `/wt/TUK-${number}`,
  archivedAt: null,
  cleaning: null,
  fromBranch: 'dev',
  columnId: 'todo',
  lastAgentId: null,
  sendCounts: {},
  heldSends: [],
  envId: null,
  envBy: null,
  filePicks: [],
  key: `TUK-${number}`,
  status: 'planning',
  ...stamped,
  ...changes,
});

const column = (
  id: string,
  name: string,
  category: ColumnCategory,
  workflowId = 'flow',
): ColumnRecord => ({
  id,
  workflowId,
  name,
  position: 1,
  category,
  color: 'gray',
  ...stamped,
});

/** To do, In progress, Review and Done, left to right. */
const columns = [
  column('todo', 'To do', 'unstarted'),
  column('doing', 'In progress', 'started'),
  column('review', 'Review', 'started'),
  column('done', 'Done', 'done'),
];

const agent = (
  id: string,
  name: string,
  mode: string | null = null,
): WorkflowAgentRecord => ({
  id,
  workflowId: 'flow',
  name,
  position: 1,
  agent: 'claude-code',
  mode,
  model: null,
  effort: null,
  instructions: '',
  autoCompact: null,
  ...stamped,
});

/** Build acts on its own; the Reviewer asks first; Helper sets no mode. */
const agents = [
  agent('build', 'Build', 'auto'),
  agent('reviewer', 'Reviewer', 'default'),
  agent('helper', 'Helper'),
];

const flow: Workflow = {
  workflow: {id: 'flow', name: 'Default', ...stamped},
  columns,
  agents,
  nodes: [],
  wires: [],
};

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
  labelIds: [],
  outcome: null,
  ...stamped,
  ...changes,
});

/** A session of `agentId`'s for t1, or with `null`, t1's story. */
const session = (
  id: string,
  agentId: string | null,
  changes: Partial<SessionState> = {},
): SessionState => ({
  id,
  projectId: 'p1',
  taskId: 't1',
  story: agentId === null,
  agentId,
  agent: 'claude-code',
  agentSessionId: null,
  clearedAt: null,
  told: null,
  mode: null,
  model: null,
  effort: null,
  autoCompact: null,
  status: 'idle',
  queued: [],
  ...stamped,
  ...changes,
});

const chat = session('chat', null, {taskId: null, story: false});

/** At `minute` past 09:00 on 2 December 2026, UTC. */
const at = (minute: number) => new Date(Date.UTC(2026, 11, 2, 9, minute));

/** The `minute`th event of a session: t1's story unless told. */
const event = (
  minute: number,
  type: string,
  data: unknown = {},
  sessionId = 'story-t1',
): SessionEventRecord => ({
  id: `${sessionId}-${minute}`,
  sessionId,
  seq: minute,
  createdAt: at(minute),
  type,
  data,
  workItemId: null,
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

const question = (
  number: number,
  changes: Partial<QuestionRecord> = {},
): QuestionRecord => ({
  id: `q${number}`,
  taskId: 't1',
  number,
  text: `Question ${number}?`,
  options: [],
  multiple: false,
  chosenOptions: [],
  customAnswer: null,
  skippedAt: null,
  toldAnswer: null,
  answeredAt: null,
  workItemId: null,
  sessionId: null,
  createdAt: at(number),
  updatedAt: at(number),
  ...changes,
});

const fact = (key: string): FactRecord => ({
  id: key,
  projectId: 'p1',
  key,
  label: key,
  value: 'Agents may.',
  labelIds: [],
  position: 1,
  ...stamped,
});

const held: HeldSend = {
  nodeId: 'fix',
  agentId: 'build',
  text: 'Fix what failed.',
  event: 'task_moved',
  why: 'failed',
  message: 'it refused',
  at: '2026-12-02T10:00:00.000Z',
};

/** Lets every promise the mocks started settle. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

/**
 * Mocks that answer the way the real ones do: p1 has `tasks`, t1 has `items`,
 * and its board is `flow`. The coding agent acts in `mode` unless a named
 * agent says otherwise. The workflow takes every move.
 */
function setup({
  tasks: initialTasks = [task(1)],
  items: initialItems = [item(1), item(2)],
  sessions = [],
  events = [],
  testCases = [],
  questions = [],
  facts = [],
  workflows = [],
  hasBoard = true,
  turnCauses = {},
  mode,
}: {
  tasks?: TaskState[];
  items?: WorkItemRecord[];
  sessions?: SessionState[];
  events?: SessionEventRecord[];
  testCases?: TestCaseRecord[];
  questions?: QuestionRecord[];
  facts?: FactRecord[];
  /** The other workflows there are. */
  workflows?: Workflow[];
  hasBoard?: boolean;
  /** What set each session's running turn off, by session id. */
  turnCauses?: Record<string, TurnCause>;
  /** The coding agent's own default mode. */
  mode?: string;
} = {}) {
  let tasks = [...initialTasks];
  let items = [...initialItems];
  const logged: Array<[string, string, unknown, string | null | undefined]> =
    [];
  const projectRepository = {
    getProject: vi
      .fn<ProjectRepository['getProject']>()
      .mockImplementation(id => Promise.resolve(id === 'p1' ? project : null)),
    updateProject: vi
      .fn<ProjectRepository['updateProject']>()
      .mockResolvedValue(true),
  };
  const taskRepository = {
    // t1 needs t3 first, and t2 needs t1.
    listNeedsByProject: vi
      .fn<TaskRepository['listNeedsByProject']>()
      .mockResolvedValue([
        {taskId: 't1', needsId: 't3'},
        {taskId: 't2', needsId: 't1'},
      ]),
    updateTask: vi
      .fn<TaskRepository['updateTask']>()
      .mockImplementation((id, changes) => {
        const found = tasks.some(t => t.id === id);
        tasks = tasks.map(t => (t.id === id ? {...t, ...changes} : t));
        return Promise.resolve(found);
      }),
  };
  const taskService = {
    getTask: vi
      .fn<TaskService['getTask']>()
      .mockImplementation(id =>
        Promise.resolve(tasks.find(t => t.id === id) ?? null),
      ),
    // By number, whatever order they were given in.
    listTasks: vi
      .fn<TaskService['listTasks']>()
      .mockImplementation(projectId =>
        Promise.resolve(
          tasks
            .filter(t => t.projectId === projectId)
            .sort((a, b) => a.number - b.number),
        ),
      ),
  };
  const workItemRepository = {
    createWorkItem: vi
      .fn<WorkItemRepository['createWorkItem']>()
      .mockImplementation(made => {
        const created = item(items.length + 1, made);
        items.push(created);
        return Promise.resolve(created);
      }),
    getWorkItem: vi
      .fn<WorkItemRepository['getWorkItem']>()
      .mockImplementation(id =>
        Promise.resolve(items.find(i => i.id === id) ?? null),
      ),
    getWorkItemByNumber: vi
      .fn<WorkItemRepository['getWorkItemByNumber']>()
      .mockImplementation((taskId, number) =>
        Promise.resolve(
          items.find(i => i.taskId === taskId && i.number === number) ?? null,
        ),
      ),
    listWorkItemsByTask: vi
      .fn<WorkItemRepository['listWorkItemsByTask']>()
      .mockImplementation(taskId =>
        Promise.resolve(
          items
            .filter(i => i.taskId === taskId)
            .sort((a, b) => a.number - b.number),
        ),
      ),
    updateWorkItem: vi
      .fn<WorkItemRepository['updateWorkItem']>()
      .mockImplementation((id, changes) => {
        const found = items.some(i => i.id === id);
        items = items.map(i => (i.id === id ? {...i, ...changes} : i));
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
  const questionRepository = {
    listQuestionsByTask: vi
      .fn<QuestionRepository['listQuestionsByTask']>()
      .mockImplementation(id =>
        Promise.resolve(questions.filter(q => q.taskId === id)),
      ),
  };
  const factRepository = {
    getFactByKey: vi
      .fn<FactRepository['getFactByKey']>()
      .mockImplementation((projectId, key) =>
        Promise.resolve(
          facts.find(f => f.projectId === projectId && f.key === key) ?? null,
        ),
      ),
  };
  const workflowService = {
    columnsOf: vi
      .fn<WorkflowService['columnsOf']>()
      .mockResolvedValue(hasBoard ? columns : []),
    boardOf: vi
      .fn<WorkflowService['boardOf']>()
      .mockResolvedValue(hasBoard ? flow : null),
    getWorkflow: vi
      .fn<WorkflowService['getWorkflow']>()
      .mockImplementation(id => {
        const found = [flow, ...workflows].find(w => w.workflow.id === id);
        return found
          ? Promise.resolve(found)
          : Promise.reject(new WorkflowNotFoundError(id));
      }),
  };
  const statusListeners = new Set<StatusListener>();
  const sessionService = {
    currentCause: vi
      .fn<SessionService['currentCause']>()
      .mockImplementation(id => turnCauses[id] ?? null),
    listTaskSessions: vi
      .fn<SessionService['listTaskSessions']>()
      .mockImplementation(id =>
        Promise.resolve(sessions.filter(s => s.taskId === id)),
      ),
    storyOf: vi
      .fn<SessionService['storyOf']>()
      .mockImplementation(of =>
        Promise.resolve(session(`story-${of.id}`, null, {taskId: of.id})),
      ),
    latestEvent: vi
      .fn<SessionService['latestEvent']>()
      .mockImplementation((sessionId, types) =>
        Promise.resolve(
          events
            .filter(e => e.sessionId === sessionId && types.includes(e.type))
            .sort((a, b) => a.seq - b.seq)
            .at(-1) ?? null,
        ),
      ),
    getSession: vi.fn<SessionService['getSession']>().mockImplementation(id => {
      const found = sessions.find(s => s.id === id);
      return found
        ? Promise.resolve(found)
        : Promise.reject(new SessionNotFoundError(id));
    }),
    onStatus: vi
      .fn<SessionService['onStatus']>()
      .mockImplementation(listener => {
        statusListeners.add(listener);
        return () => {
          statusListeners.delete(listener);
        };
      }),
    log: vi
      .fn<SessionService['log']>()
      .mockImplementation((sessionId, type, data, workItemId) => {
        logged.push([sessionId, type, data, workItemId]);
        return Promise.resolve({
          ...event(logged.length, type, data, sessionId),
          workItemId: workItemId ?? null,
        });
      }),
  };
  // Like the real one: a session's own settings first, then the defaults.
  const codingAgentService = {
    settingsFor: vi
      .fn<CodingAgentService['settingsFor']>()
      .mockImplementation((_agent, own) => {
        const its = own.mode ?? mode;
        return Promise.resolve(its === undefined ? {} : {mode: its});
      }),
  };
  const graphRunner = {
    personActed: vi.fn<GraphRunner['personActed']>().mockResolvedValue(),
    moveTask: vi
      .fn<GraphRunner['moveTask']>()
      .mockImplementation((_taskId, columnId) =>
        Promise.resolve({moved: true, columnId, refusal: null}),
      ),
    checkMove: vi.fn<GraphRunner['checkMove']>().mockResolvedValue(null),
    moveAfterTurn: vi.fn<GraphRunner['moveAfterTurn']>(),
    refusals: vi
      .fn<GraphRunner['refusals']>()
      .mockResolvedValue({todo: null, doing: 'Not yet.'}),
    fire: vi.fn<GraphRunner['fire']>().mockResolvedValue(),
    answererOf: vi
      .fn<GraphRunner['answererOf']>()
      .mockResolvedValue(agents[0] ?? null),
    askForChanges: vi
      .fn<GraphRunner['askForChanges']>()
      .mockImplementation((_taskId, asks) =>
        Promise.resolve(
          asks.map(
            ({agentId}) => agents.find(a => a.id === agentId)?.name ?? '?',
          ),
        ),
      ),
    stateOf: vi.fn<GraphRunner['stateOf']>().mockResolvedValue('idle'),
    stopAgent: vi.fn<GraphRunner['stopAgent']>().mockResolvedValue(),
    continueAgent: vi
      .fn<GraphRunner['continueAgent']>()
      .mockResolvedValue(null),
    pause: vi.fn<GraphRunner['pause']>(),
    resume: vi.fn<GraphRunner['resume']>().mockResolvedValue(null),
  };
  const workItemService = {
    addWorkItem: vi
      .fn<WorkItemService['addWorkItem']>()
      .mockImplementation((taskId, {title, description = ''}) => {
        const added = item(items.length + 1, {taskId, title, description});
        items.push(added);
        return Promise.resolve(added);
      }),
  };
  const workItemTurns = {
    start: vi
      .fn<WorkItemTurns['start']>()
      .mockImplementation((_sessionId, number) =>
        Promise.resolve(item(number, {status: 'active'})),
      ),
    finish: vi
      .fn<WorkItemTurns['finish']>()
      .mockResolvedValue({item: item(1, {status: 'active'}), asked: null}),
    gotFurther: vi.fn<WorkItemTurns['gotFurther']>(),
    doerOf: vi.fn<WorkItemTurns['doerOf']>().mockResolvedValue(null),
  };
  const worktreeService = {
    leftovers: vi
      .fn<WorktreeService['leftovers']>()
      .mockResolvedValue({uncommitted: [], commitsOnNoBranch: []}),
  };
  const boardWatchers = new Set<(taskId: string) => void>();
  const boardEvents = {
    changed: vi.fn<BoardEvents['changed']>().mockImplementation(taskId => {
      for (const watcher of Array.from(boardWatchers)) watcher(taskId);
    }),
    watch: vi.fn<BoardEvents['watch']>().mockImplementation(watcher => {
      boardWatchers.add(watcher);
      return () => {
        boardWatchers.delete(watcher);
      };
    }),
  };
  // BoardService only uses these methods, so only those are mocked.
  const service = new BoardService({
    projectRepository: projectRepository as unknown as ProjectRepository,
    taskRepository: taskRepository as unknown as TaskRepository,
    workItemRepository: workItemRepository as unknown as WorkItemRepository,
    testCaseRepository: testCaseRepository as unknown as TestCaseRepository,
    questionRepository: questionRepository as unknown as QuestionRepository,
    factRepository: factRepository as unknown as FactRepository,
    taskService: taskService as unknown as TaskService,
    workflowService: workflowService as unknown as WorkflowService,
    sessionService: sessionService as unknown as SessionService,
    codingAgentService,
    workItemService,
    worktreeService,
    graphRunner: graphRunner as unknown as GraphRunner,
    workItemTurns: workItemTurns as unknown as WorkItemTurns,
    boardEvents: boardEvents as unknown as BoardEvents,
  });
  return {
    service,
    projectRepository,
    taskRepository,
    taskService,
    workItemRepository,
    sessionService,
    codingAgentService,
    workItemService,
    graphRunner,
    workItemTurns,
    worktreeService,
    boardEvents,
    logged,
    itemNow: (number: number) =>
      items.find(i => i.number === number) as WorkItemRecord,
    taskNow: (id: string) => tasks.find(t => t.id === id) as TaskState,
    /** Changes the tasks as saved, without telling anyone. */
    setTasks: (next: TaskState[]) => {
      tasks = next;
    },
    /** How many watch the board's changes, and sessions' statuses. */
    listening: () => ({
      board: boardWatchers.size,
      status: statusListeners.size,
    }),
    /** A session's status changed. */
    statusChanged: (sessionId: string) => {
      for (const listener of statusListeners) {
        listener(sessionId, {status: 'working', queued: []});
      }
    },
  };
}

/** Whether every call of `first` came before any of `then`. */
const cameBefore = (
  first: {mock: {invocationCallOrder: number[]}},
  then: {mock: {invocationCallOrder: number[]}},
) =>
  Math.max(...first.mock.invocationCallOrder) <
  Math.min(...then.mock.invocationCallOrder);

/** A named agent's row on a card, when it doesn't run and nothing is known. */
const stoppedAgent = (id: string, name: string) => ({
  id,
  name,
  agent: 'claude-code',
  sessionId: `s-${id === 'reviewer' ? 'review' : id}`,
  running: false,
  why: null,
  message: null,
  question: null,
  at: null,
  canContinue: false,
});

describe('a card', () => {
  it("has its task, its work items in order, its test cases' count and its named agents' sessions", async () => {
    const building = session('s-build', 'build');
    const reviewing = session('s-review', 'reviewer');
    const {service} = setup({
      items: [
        item(2),
        item(1, {status: 'done'}),
        item(3, {taskId: 't2', id: 'w-other'}),
      ],
      sessions: [
        session('story-t1', null),
        // Cleared: no longer the Reviewer's.
        session('s-old', 'reviewer', {clearedAt: new Date(0)}),
        building,
        reviewing,
        session('s-other', 'build', {taskId: 't2'}),
      ],
      testCases: [
        testCase('w1', 1, 'passed'),
        testCase('w1', 2, 'failed'),
        testCase('w2', 1, 'passed'),
        testCase('w2', 2, 'untested'),
        testCase('w-other', 1, 'passed'),
      ],
    });

    expect(await service.getTask('t1')).toEqual({
      ...task(1),
      workItems: [
        {number: 1, title: 'Item 1', status: 'done'},
        {number: 2, title: 'Item 2', status: 'todo'},
      ],
      tests: {passed: 2, total: 4},
      sessions: [building, reviewing],
      attention: null,
      state: 'idle',
      agents: [
        {...stoppedAgent('build', 'Build'), why: 'finished'},
        {...stoppedAgent('reviewer', 'Reviewer'), why: 'finished'},
      ],
      needs: ['t3'],
    } satisfies BoardTask);
  });

  it("is there for each of the project's tasks, by number", async () => {
    const {service} = setup({
      tasks: [task(2), task(1), task(3, {projectId: 'p2'})],
    });

    expect(
      (await service.listTasks('p1')).map(t => [t.key, t.workItems.length]),
    ).toEqual([
      ['TUK-1', 2],
      ['TUK-2', 0],
    ]);
  });

  it('is refused for a task that does not exist', async () => {
    const {service} = setup();

    await expect(service.getTask('nope')).rejects.toStrictEqual(
      new TaskNotFoundError('nope'),
    );
  });

  describe('says what waits on the person', () => {
    const attention = async (given: Parameters<typeof setup>[0]) =>
      (await setup(given).service.getTask('t1')).attention;

    it('is the question not answered yet, or how many there are, before anything else', async () => {
      const asking = session('s-build', 'build', {status: 'waiting'});

      expect(
        await attention({
          questions: [question(1, {answeredAt: at(5)}), question(2)],
          sessions: [asking],
          events: [event(9, 'would_lose', {message: 'It crashed.'})],
        }),
      ).toEqual({kind: 'question', message: 'Question 2?', at: at(2)});
      expect(
        await attention({questions: [question(1), question(2), question(3)]}),
      ).toEqual({
        kind: 'question',
        message: '3 questions wait for your answer.',
        at: at(1),
      });
      expect(
        await attention({questions: [question(1, {answeredAt: at(5)})]}),
      ).toBeNull();
    });

    it('is an agent that asks for permission, since it asked', async () => {
      const sessions = [
        session('s-build', 'build', {status: 'working'}),
        session('s-review', 'reviewer', {status: 'waiting', updatedAt: at(1)}),
      ];

      expect(
        await attention({
          sessions,
          events: [
            event(3, 'permission_asked', {}, 's-review'),
            event(7, 'permission_asked', {}, 's-build'),
          ],
        }),
      ).toEqual({
        kind: 'permission',
        message: 'An agent asks for permission.',
        at: at(3),
      });
      expect((await attention({sessions}))?.at).toEqual(at(1));
    });

    it.each([
      [
        'a move that was refused',
        'move_refused',
        {to: 'In progress', message: "Q1 isn't answered yet."},
        'refused',
        "Not moved to In progress. Q1 isn't answered yet.",
      ],
    ])('is %s', async (_, type, data, kind, message) => {
      expect(
        await attention({
          events: [
            event(1, 'moved'),
            event(4, type, data),
            event(5, 'comment'),
          ],
        }),
      ).toEqual({kind, message, at: at(4)});
    });

    it.each([
      [{why: 'stopped'}, 'Build stopped by you'],
      [
        {why: 'stopped', message: 'tukod was closed'},
        'Build stopped: tukod was closed',
      ],
      [{why: 'told'}, 'Build paused: you told it to wait'],
      [{why: 'told', message: 'the key'}, 'Build paused: the key'],
      [
        {why: 'failed', message: 'You hit your usage limit.'},
        'Build failed: You hit your usage limit.',
      ],
      [{why: 'failed'}, 'Build failed: its turn ended early'],
      [
        {why: 'loop', message: 'went round 5 times on its own'},
        'Build stopped: it went round 5 times on its own',
      ],
      [{why: 'unanswered'}, 'Build stopped: its question was removed'],
    ] as const)(
      'is an agent that stopped before it was through, and why: %o',
      async (why, message) => {
        const {message: _, ...was} = held;
        expect(
          await attention({
            tasks: [task(1, {heldSends: [{...was, ...why}]})],
            // What is held says it, whatever its story ends on.
            events: [event(5, 'moved')],
          }),
        ).toEqual({kind: 'stopped', message, at: new Date(held.at)});
      },
    );

    it('is nothing for one held back until a question is answered', async () => {
      expect(
        await attention({
          tasks: [task(1, {heldSends: [{...held, why: 'waits'}]})],
        }),
      ).toBeNull();
    });

    it('is nothing once something else happened since', async () => {
      for (const type of [
        'moved',
        'item_started',
        'kept_going',
        'turn_stuck',
        'work_stopped',
        'loop_stopped',
      ]) {
        expect(
          await attention({
            events: [
              event(1, 'would_lose', {message: 'A file.'}),
              event(2, type),
            ],
          }),
        ).toBeNull();
      }
    });

    it('is nothing for a refusal the agent that asked was told: it sees to it itself', async () => {
      expect(
        await attention({
          events: [
            event(1, 'turn_stuck', {message: 'It crashed.'}),
            event(2, 'move_refused', {
              to: 'Review',
              message: 'Not all done.',
              told: true,
            }),
          ],
        }),
      ).toBeNull();
    });

    it('is nothing while its agents work, or have something queued', async () => {
      const tasks = [task(1, {heldSends: [held]})];

      expect(
        await attention({
          tasks,
          sessions: [session('s-build', 'build', {status: 'working'})],
        }),
      ).toBeNull();
      expect(
        await attention({
          tasks,
          sessions: [session('s-build', 'build', {queued: [NEXT]})],
        }),
      ).toBeNull();
    });

    it('is nothing once it is archived or cancelled', async () => {
      for (const closed of [{archivedAt: at(1)}, {cancelledAt: at(1)}]) {
        expect(
          await attention({
            tasks: [task(1, closed)],
            questions: [question(1)],
          }),
        ).toBeNull();
      }
    });
  });

  it('says what it is doing as a whole, and idle once it is archived or cancelled', async () => {
    const stateNow = async (changes: Partial<TaskState>) => {
      const {service, graphRunner} = setup({tasks: [task(1, changes)]});
      graphRunner.stateOf.mockResolvedValue('paused');
      return (await service.getTask('t1')).state;
    };

    expect(await stateNow({})).toBe('paused');
    expect(await stateNow({archivedAt: at(1)})).toBe('idle');
    expect(await stateNow({cancelledAt: at(1)})).toBe('idle');
  });

  describe('says of each named agent on it', () => {
    const build = stoppedAgent('build', 'Build');
    const rowsOf = async (given: Parameters<typeof setup>[0]) =>
      (await setup(given).service.getTask('t1')).agents;

    it('that it runs, since it was last told something', async () => {
      for (const changes of [
        {status: 'working'},
        {queued: [NEXT]},
      ] satisfies Array<Partial<SessionState>>) {
        expect(
          await rowsOf({
            sessions: [session('s-build', 'build', changes)],
            events: [
              event(2, 'prompt', {}, 's-build'),
              event(4, 'prompt', {}, 's-build'),
              event(5, 'message', {}, 's-build'),
            ],
            // It is at it again, whatever is still held back.
            tasks: [task(1, {heldSends: [held]})],
          }),
        ).toEqual([{...build, running: true, at: at(4)}]);
      }
    });

    it('that it asks for permission, or waits on a question it asked', async () => {
      expect(
        await rowsOf({
          sessions: [session('s-build', 'build', {status: 'waiting'})],
          events: [event(3, 'permission_asked', {}, 's-build')],
        }),
      ).toEqual([{...build, why: 'permission', at: at(3)}]);
      expect(
        await rowsOf({
          sessions: [session('s-build', 'build')],
          questions: [
            question(1, {sessionId: 's-build', answeredAt: at(5)}),
            question(2),
            question(3, {sessionId: 's-build'}),
          ],
        }),
      ).toEqual([{...build, why: 'question', question: 3, at: at(3)}]);
    });

    it("that it waits on another's question, when it can't go on before that is answered", async () => {
      expect(
        await rowsOf({
          sessions: [session('s-build', 'build')],
          tasks: [task(1, {heldSends: [{...held, why: 'waits'}]})],
          questions: [question(2)],
        }),
      ).toEqual([{...build, why: 'question', question: 2, at: at(2)}]);
    });

    it('why it stopped before it was through, and that it can go on unless the task is closed', async () => {
      const stoppedOn = (changes: Partial<TaskState>) =>
        rowsOf({
          sessions: [
            session('s-build', 'build'),
            session('s-review', 'reviewer'),
          ],
          tasks: [task(1, {heldSends: [held], ...changes})],
        });
      const failed = {
        ...build,
        why: 'failed',
        message: 'it refused',
        at: new Date(held.at),
      };

      expect(await stoppedOn({})).toEqual([
        {...failed, canContinue: true},
        {...stoppedAgent('reviewer', 'Reviewer'), why: 'finished'},
      ]);
      expect((await stoppedOn({cancelledAt: at(1)}))[0]).toEqual(failed);
      expect((await stoppedOn({archivedAt: at(1)}))[0]).toEqual(failed);
    });

    it('why it stopped too when its conversation was ended before', async () => {
      expect(
        await rowsOf({tasks: [task(1, {heldSends: [{...held, why: 'loop'}]})]}),
      ).toEqual([
        {
          ...build,
          sessionId: null,
          why: 'loop',
          message: 'it refused',
          at: new Date(held.at),
          canContinue: true,
        },
      ]);
    });

    it('that it is through, since its last turn ended', async () => {
      expect(
        await rowsOf({
          sessions: [session('s-build', 'build')],
          events: [event(6, 'stop', {}, 's-build')],
        }),
      ).toEqual([{...build, why: 'finished', at: at(6)}]);
    });

    it("nothing of one with no conversation on it, in the workflow's order", async () => {
      expect(
        (
          await rowsOf({
            sessions: [
              session('s-review', 'reviewer'),
              session('s-build', 'build'),
            ],
          })
        ).map(a => a.name),
      ).toEqual(['Build', 'Reviewer']);
    });
  });
});

describe('watchBoard', () => {
  /** The keys and columns each call of the watcher heard. */
  const heard = (watcher: {mock: {calls: Array<[BoardTask[]]>}}) =>
    watcher.mock.calls.map(([tasks]) =>
      tasks.map(t => `${t.key} ${t.columnId}`),
    );

  it('tells the tasks now, and again when one changes, is made, moves or is removed, by number', async () => {
    const {service, boardEvents, setTasks} = setup({tasks: [task(2)]});
    const watcher = vi.fn<(tasks: BoardTask[]) => void>();

    const stop = service.watchBoard('p1', watcher);
    await settle();
    setTasks([task(1), task(2)]);
    boardEvents.changed('t1');
    await settle();
    setTasks([task(1), task(2, {columnId: 'doing'})]);
    boardEvents.changed('t2');
    await settle();
    setTasks([task(2, {columnId: 'doing'})]);
    boardEvents.changed('t1');
    await settle();
    stop();

    expect(heard(watcher)).toEqual([
      ['TUK-2 todo'],
      ['TUK-1 todo', 'TUK-2 todo'],
      ['TUK-1 todo', 'TUK-2 doing'],
      ['TUK-2 doing'],
    ]);
  });

  it('reads changes close together once, and only the tasks that changed', async () => {
    const {service, boardEvents, taskService} = setup({
      tasks: [task(1), task(2)],
    });
    const watcher = vi.fn<(tasks: BoardTask[]) => void>();
    const stop = service.watchBoard('p1', watcher);
    await settle();

    boardEvents.changed('t1');
    boardEvents.changed('t1');
    boardEvents.changed('t1');
    await settle();
    stop();

    expect(watcher).toHaveBeenCalledTimes(2);
    expect(taskService.getTask.mock.calls).toEqual([['t1']]);
    expect(taskService.listTasks).toHaveBeenCalledOnce();
  });

  it('tells a change that came while it was reading, too', async () => {
    const {service, boardEvents, taskService, setTasks} = setup();
    const watcher = vi.fn<(tasks: BoardTask[]) => void>();
    const stop = service.watchBoard('p1', watcher);
    await settle();
    // While t1 is read, as it was, it moves on.
    taskService.getTask.mockImplementationOnce(() => {
      setTasks([task(1, {columnId: 'review'})]);
      boardEvents.changed('t1');
      return Promise.resolve(task(1, {columnId: 'doing'}));
    });

    boardEvents.changed('t1');
    await settle();
    stop();

    expect(heard(watcher)).toEqual([
      ['TUK-1 todo'],
      ['TUK-1 doing'],
      ['TUK-1 review'],
    ]);
  });

  it('goes on after a read that failed, with what changed during it', async () => {
    const {service, boardEvents, taskService, setTasks} = setup({
      tasks: [task(1), task(2)],
    });
    const watcher = vi.fn<(tasks: BoardTask[]) => void>();
    const stop = service.watchBoard('p1', watcher);
    await settle();
    taskService.getTask.mockImplementationOnce(() => {
      setTasks([task(1), task(2, {columnId: 'doing'})]);
      boardEvents.changed('t2');
      return Promise.reject(new Error('The database is busy.'));
    });

    boardEvents.changed('t1');
    await settle();
    stop();

    expect(heard(watcher)).toEqual([
      ['TUK-1 todo', 'TUK-2 todo'],
      ['TUK-1 todo', 'TUK-2 doing'],
    ]);
  });

  it("leaves out another project's tasks", async () => {
    const {service, boardEvents} = setup({
      tasks: [task(1), task(2, {projectId: 'p2'})],
    });
    const watcher = vi.fn<(tasks: BoardTask[]) => void>();
    const stop = service.watchBoard('p1', watcher);
    await settle();

    boardEvents.changed('t2');
    await settle();
    stop();

    expect(heard(watcher).every(keys => keys.join() === 'TUK-1 todo')).toBe(
      true,
    );
  });

  it("tells when one of a task's agents starts or stops, but not a chat", async () => {
    const {service, statusChanged} = setup({
      sessions: [session('s-build', 'build'), chat],
    });
    const watcher = vi.fn<(tasks: BoardTask[]) => void>();
    const stop = service.watchBoard('p1', watcher);
    await settle();

    statusChanged('chat');
    // One deleted since says nothing either.
    statusChanged('gone');
    await settle();
    expect(watcher).toHaveBeenCalledTimes(1);
    statusChanged('s-build');
    await settle();
    stop();

    expect(watcher).toHaveBeenCalledTimes(2);
  });

  it('tells nothing once stopped, even what it was reading as it stopped', async () => {
    const {service, boardEvents, taskService, statusChanged, listening} = setup(
      {sessions: [session('s-build', 'build')]},
    );
    const watcher = vi.fn<(tasks: BoardTask[]) => void>();
    const stop = service.watchBoard('p1', watcher);
    await settle();
    expect(listening()).toEqual({board: 1, status: 1});

    taskService.getTask.mockImplementationOnce(() => {
      stop();
      return Promise.resolve(task(1));
    });
    boardEvents.changed('t1');
    await settle();
    expect(taskService.getTask).toHaveBeenCalledOnce();
    expect(listening()).toEqual({board: 0, status: 0});
    boardEvents.changed('t1');
    statusChanged('s-build');
    await settle();

    expect(watcher).toHaveBeenCalledTimes(1);
  });
});

describe('moveTask', () => {
  it("moves a task to a column by its name, whatever its case, or its id, for the person, starting the loops' counts again first", async () => {
    const {service, graphRunner} = setup({tasks: [task(1), task(2)]});

    expect(await service.moveTask('t1', ' REVIEW ')).toEqual({
      moved: true,
      columnId: 'review',
      refusal: null,
    });
    expect(cameBefore(graphRunner.personActed, graphRunner.moveTask)).toBe(
      true,
    );
    await service.moveTask('t2', 'doing');

    expect(graphRunner.personActed.mock.calls).toEqual([['t1'], ['t2']]);
    expect(graphRunner.moveTask.mock.calls).toEqual([
      ['t1', 'review', 'person'],
      ['t2', 'doing', 'person'],
    ]);
  });

  it('says why when the workflow refuses', async () => {
    const {service, graphRunner} = setup();
    const refused: MoveOutcome = {
      moved: false,
      columnId: 'todo',
      refusal: 'Not yet.',
    };
    graphRunner.moveTask.mockResolvedValueOnce(refused);

    expect(await service.moveTask('t1', 'Done')).toEqual(refused);
  });

  it("refuses a column the board doesn't have, naming those it does, and a task that does not exist", async () => {
    const {service, graphRunner} = setup();

    await expect(service.moveTask('t1', ' Shipped ')).rejects.toStrictEqual(
      new UnknownColumnError('Shipped', [
        'To do',
        'In progress',
        'Review',
        'Done',
      ]),
    );
    await expect(service.moveTask('nope', 'Done')).rejects.toStrictEqual(
      new TaskNotFoundError('nope'),
    );
    expect(graphRunner.personActed).not.toHaveBeenCalled();
    expect(graphRunner.moveTask).not.toHaveBeenCalled();
  });
});

describe('moveChecks', () => {
  it('says which columns would refuse the task if the person moved it there', async () => {
    const {service, graphRunner} = setup();

    expect(await service.moveChecks('t1')).toEqual({
      todo: null,
      doing: 'Not yet.',
    });
    expect(graphRunner.refusals.mock.calls).toEqual([[task(1), 'person']]);
  });
});

describe('moveForAgent', () => {
  const sessions = [
    session('s-build', 'build'),
    session('s-review', 'reviewer'),
    session('s-helper', 'helper', {agent: 'antigravity'}),
    session('story-t1', null),
    chat,
  ];
  const byPerson = {event: 'comment_added', byPerson: true};
  const byWorkflow = {event: 'task_moved', byPerson: false};

  it('takes the move of an agent that acts on its own, for once its turn ends, and moves nothing yet', async () => {
    const {service, graphRunner} = setup({sessions});

    expect(await service.moveForAgent('s-build', 'review')).toEqual({
      taken: true,
      message: 'TUK-1 moves to "Review" once your turn ends.',
    });
    expect(graphRunner.checkMove.mock.calls).toEqual([
      [task(1), 'review', 'agent'],
    ]);
    expect(graphRunner.moveAfterTurn.mock.calls).toEqual([
      ['s-build', {taskId: 't1', toColumnId: 'review'}],
    ]);
    expect(graphRunner.moveTask).not.toHaveBeenCalled();
    // The person didn't step in: a loop still counts.
    expect(graphRunner.personActed).not.toHaveBeenCalled();
  });

  it('has an agent in a mode that asks ask the person first', async () => {
    const {service, graphRunner, codingAgentService} = setup({sessions});

    expect(await service.moveForAgent('s-review', 'Review')).toEqual({
      taken: false,
      message:
        'Ask the person first: ask_question whether to move TUK-1 to "Review", end your turn, and move it with told_by_person once they say yes.',
    });
    expect(graphRunner.moveAfterTurn).not.toHaveBeenCalled();
    expect(codingAgentService.settingsFor.mock.calls).toEqual([
      [
        'claude-code',
        {mode: 'default', model: null, effort: null, autoCompact: null},
      ],
    ]);
  });

  it("goes by the coding agent's own mode for an agent that sets none", async () => {
    const asks = setup({sessions});
    const acts = setup({sessions, mode: 'bypassPermissions'});

    expect((await asks.service.moveForAgent('s-helper', 'Review')).taken).toBe(
      false,
    );
    expect((await acts.service.moveForAgent('s-helper', 'Review')).taken).toBe(
      true,
    );
    expect(acts.codingAgentService.settingsFor).toHaveBeenCalledWith(
      'antigravity',
      {mode: null, model: null, effort: null, autoCompact: null},
    );
  });

  it('leaves a done column to the person, even for an agent that acts on its own', async () => {
    const {service, graphRunner} = setup({sessions});

    expect(await service.moveForAgent('s-build', 'Done')).toEqual({
      taken: false,
      message:
        'Moving it to "Done" is the person\'s to do. Ask them with ask_question, and move it once they say yes.',
    });
    expect(graphRunner.moveAfterTurn).not.toHaveBeenCalled();
  });

  it('takes it from any agent the person told to, to a done column too', async () => {
    const {service, graphRunner} = setup({
      sessions,
      turnCauses: {'s-review': byPerson},
    });

    for (const to of ['Review', 'Done']) {
      expect(
        await service.moveForAgent('s-review', to, {toldByPerson: true}),
      ).toMatchObject({taken: true});
    }
    expect(graphRunner.moveAfterTurn.mock.calls).toEqual([
      ['s-review', {taskId: 't1', toColumnId: 'review'}],
      ['s-review', {taskId: 't1', toColumnId: 'done'}],
    ]);
  });

  it("doesn't take its word that the person told it to when nothing they said set its turn off", async () => {
    const {service, graphRunner} = setup({
      sessions,
      turnCauses: {'s-build': byWorkflow},
    });

    for (const id of ['s-build', 's-review']) {
      expect(
        await service.moveForAgent(id, 'Review', {toldByPerson: true}),
      ).toEqual({
        taken: false,
        message:
          'Nothing the person said to you this turn told you to. Ask them with ask_question, end your turn, and move it once they say yes.',
      });
    }
    expect(graphRunner.moveAfterTurn).not.toHaveBeenCalled();
  });

  it("takes it when a rule of the project lets it, to a done column too, and not for a rule it doesn't have", async () => {
    const {service, graphRunner} = setup({
      sessions,
      facts: [fact('rule.agents-finish'), fact('glance.language')],
    });

    expect(
      await service.moveForAgent('s-review', 'Done', {
        rule: ' rule.agents-finish ',
      }),
    ).toMatchObject({taken: true});
    for (const rule of ['rule.nope', 'glance.language']) {
      expect(await service.moveForAgent('s-build', 'Review', {rule})).toEqual({
        taken: false,
        message: `The project has no rule "${rule}".`,
      });
    }
    expect(graphRunner.moveAfterTurn.mock.calls).toEqual([
      ['s-review', {taskId: 't1', toColumnId: 'done'}],
    ]);
  });

  it('says so when it is there already', async () => {
    const {service, graphRunner, logged} = setup({sessions});

    expect(await service.moveForAgent('s-build', 'to do')).toEqual({
      taken: false,
      message: 'TUK-1 is in "To do" already.',
    });
    expect(graphRunner.checkMove).not.toHaveBeenCalled();
    expect(graphRunner.moveAfterTurn).not.toHaveBeenCalled();
    expect(logged).toEqual([]);
  });

  it("tells it why the workflow refuses, and keeps that in the task's story as told", async () => {
    const {service, graphRunner, logged, boardEvents} = setup({sessions});
    graphRunner.checkMove.mockResolvedValue('Tests first.');

    expect(await service.moveForAgent('s-build', 'Review')).toEqual({
      taken: false,
      message: "It can't move there: Tests first.",
    });

    expect(logged).toEqual([
      [
        'story-t1',
        'move_refused',
        {
          from: 'To do',
          to: 'Review',
          by: 'agent',
          agent: 'Build',
          message: 'Tests first.',
          told: true,
        },
        undefined,
      ],
    ]);
    expect(boardEvents.changed.mock.calls).toEqual([['t1']]);
    expect(graphRunner.moveAfterTurn).not.toHaveBeenCalled();
  });

  it('keeps the refusal of a task that is in no column too', async () => {
    const {service, graphRunner, logged} = setup({
      sessions,
      tasks: [task(1, {columnId: null})],
    });
    graphRunner.checkMove.mockResolvedValue('Tests first.');

    await service.moveForAgent('s-build', 'Review');

    expect(logged.map(([, type, data]) => [type, data])).toEqual([
      ['move_refused', expect.objectContaining({from: null, to: 'Review'})],
    ]);
  });

  it("refuses a session that is no named agent's, and a column the board doesn't have", async () => {
    const {service} = setup({sessions});

    for (const id of ['chat', 'story-t1']) {
      await expect(service.moveForAgent(id, 'Review')).rejects.toStrictEqual(
        new NotAnAgentSessionError(id),
      );
    }
    await expect(
      service.moveForAgent('s-build', 'Shipped'),
    ).rejects.toBeInstanceOf(UnknownColumnError);
  });
});

describe('actsAlone', () => {
  it('is so for a mode that asks nothing, and not for one that asks, only edits by itself, or is not known', () => {
    for (const mode of ['auto', 'bypassPermissions', 'yolo', 'dontAsk']) {
      expect([mode, actsAlone(mode)]).toEqual([mode, true]);
    }
    for (const mode of [
      'default',
      'plan',
      'acceptEdits',
      'auto_edit',
      undefined,
    ]) {
      expect([mode, actsAlone(mode)]).toEqual([mode, false]);
    }
  });
});

describe('mentionsIn', () => {
  const named = (...names: string[]) => names.map(name => ({name}));
  const found = (text: string, ...names: string[]) =>
    mentionsIn(text, named(...names))
      .map(a => a.name)
      .sort();

  it('finds each agent named with an @, whatever its case, once', () => {
    expect(
      found('@reviewer, look. (@Build) and @BUILD!', 'Build', 'Reviewer'),
    ).toEqual(['Build', 'Reviewer']);
    expect(found('Build this', 'Build', 'Reviewer')).toEqual([]);
  });

  it('takes the longest name that fits, and each of two that are both named', () => {
    expect(found('@Build lead, look', 'Build', 'Build lead')).toEqual([
      'Build lead',
    ]);
    expect(found('@Build lead and @build', 'Build', 'Build lead')).toEqual([
      'Build',
      'Build lead',
    ]);
  });

  it("doesn't take part of a longer word or an email address for one", () => {
    expect(found('@Builder and me@build', 'Build')).toEqual([]);
  });

  it('finds names with signs in them', () => {
    expect(found('@C++ (v2) look', 'C++ (v2)', 'C')).toEqual(['C++ (v2)']);
  });
});

describe('commentOnTask', () => {
  it("logs the person's comment in the task's story and runs the On comment added chains with it, starting the loops' counts again first", async () => {
    const {service, graphRunner, boardEvents, logged} = setup();

    await service.commentOnTask('t1', '  Use the keychain.  ');

    expect(logged).toEqual([
      ['story-t1', 'comment', {text: 'Use the keychain.'}, undefined],
    ]);
    expect(boardEvents.changed).toHaveBeenCalledWith('t1');
    expect(graphRunner.fire.mock.calls).toEqual([
      [
        't1',
        'comment_added',
        {mentions: [], values: {comment: 'Use the keychain.'}, images: []},
      ],
    ]);
    expect(graphRunner.personActed.mock.calls).toEqual([['t1']]);
    expect(cameBefore(graphRunner.personActed, graphRunner.fire)).toBe(true);
    // Replying never moves the card.
    expect(graphRunner.moveTask).not.toHaveBeenCalled();
    expect(graphRunner.askForChanges).not.toHaveBeenCalled();
  });

  it('says which agents it names', async () => {
    const {service, graphRunner} = setup();

    await service.commentOnTask('t1', '@reviewer is this right?');

    expect(graphRunner.fire.mock.calls[0]?.[2]).toEqual({
      mentions: ['reviewer'],
      values: {comment: '@reviewer is this right?'},
      images: [],
    });
  });

  it('names no one on a project with no board', async () => {
    const {service, graphRunner} = setup({hasBoard: false});

    await service.commentOnTask('t1', '@Build hi');

    expect(graphRunner.fire.mock.calls[0]?.[2].mentions).toEqual([]);
  });

  it('takes pictures with the comment, which may be pictures only, and passes them to the chains', async () => {
    const {service, graphRunner, logged} = setup();
    const shot = {mimeType: 'image/png', data: 'iVBORw0KGgo='};

    await service.commentOnTask('t1', ' ', [shot]);

    expect(logged).toEqual([
      ['story-t1', 'comment', {text: '', images: [shot]}, undefined],
    ]);
    expect(graphRunner.fire.mock.calls).toEqual([
      [
        't1',
        'comment_added',
        {mentions: [], values: {comment: ''}, images: [shot]},
      ],
    ]);
  });

  it('takes files with the comment, which may be files only, and passes them to the chains', async () => {
    const {service, graphRunner, logged} = setup();
    const plan = {name: 'plan.pdf', path: '/sent/t1/a/plan.pdf', size: 3};

    await service.commentOnTask('t1', ' ', [], [plan]);

    expect(logged).toEqual([
      ['story-t1', 'comment', {text: '', files: [plan]}, undefined],
    ]);
    expect(graphRunner.fire.mock.calls).toEqual([
      [
        't1',
        'comment_added',
        {mentions: [], values: {comment: ''}, images: [], files: [plan]},
      ],
    ]);
  });

  it('refuses a blank comment, and one on a task that does not exist', async () => {
    const {service, graphRunner, logged} = setup();

    await expect(service.commentOnTask('t1', ' \n ')).rejects.toStrictEqual(
      new BlankCommentError(),
    );
    await expect(service.commentOnTask('nope', 'Hi')).rejects.toStrictEqual(
      new TaskNotFoundError('nope'),
    );
    expect(logged).toEqual([]);
    expect(graphRunner.personActed).not.toHaveBeenCalled();
    expect(graphRunner.fire).not.toHaveBeenCalled();
  });
});

describe('answererOf', () => {
  it('names the agent that would answer a comment that names none, if any would', async () => {
    const {service, graphRunner} = setup();

    expect(await service.answererOf('t1')).toBe('Build');
    graphRunner.answererOf.mockResolvedValueOnce(null);
    expect(await service.answererOf('t1')).toBeNull();
    expect(graphRunner.answererOf.mock.calls).toEqual([[task(1)], [task(1)]]);
  });

  it('refuses a task that does not exist', async () => {
    const {service} = setup();

    await expect(service.answererOf('nope')).rejects.toStrictEqual(
      new TaskNotFoundError('nope'),
    );
  });
});

describe('requestChanges', () => {
  /** In Review, after Build did both of its work items. */
  const reviewed = {
    tasks: [task(1, {columnId: 'review', lastAgentId: 'reviewer'})],
    items: [item(1, {status: 'done'}), item(2, {status: 'done'})],
  };

  it('has the work items named done again, and sends each to the agent that did it, the rest to the last one on the task', async () => {
    const {
      service,
      graphRunner,
      workItemTurns,
      workItemRepository,
      itemNow,
      logged,
      boardEvents,
    } = setup(reviewed);
    graphRunner.answererOf.mockResolvedValue(agents[1] ?? null);
    workItemTurns.doerOf.mockResolvedValueOnce('build');

    expect(
      await service.requestChanges('t1', {
        items: [{number: 1, text: ' Name it users '}],
        text: ' Update the readme \nand the docs. ',
      }),
    ).toEqual({told: ['Build', 'Reviewer']});

    expect(graphRunner.askForChanges.mock.calls).toEqual([
      [
        't1',
        [
          {
            agentId: 'build',
            text: [
              'The person asks for changes on TUK-1.',
              'W1, Item 1:\nName it users',
              'W1 is to do again: turn it on with start_work_item first.',
            ].join('\n\n'),
          },
          {
            agentId: 'reviewer',
            text: [
              'The person asks for changes on TUK-1.',
              'Update the readme \nand the docs.',
            ].join('\n\n'),
          },
        ],
      ],
    ]);
    expect(itemNow(1)).toMatchObject({
      status: 'todo',
      request: 'Name it users',
    });
    expect(itemNow(2)).toMatchObject({status: 'done', request: null});
    // It is told, so it isn't kept as a work item too.
    expect(workItemRepository.createWorkItem).not.toHaveBeenCalled();
    expect(logged).toEqual([
      [
        'story-t1',
        'changes_requested',
        {
          by: 'person',
          items: [{number: 1, text: 'Name it users'}],
          text: 'Update the readme \nand the docs.',
        },
        undefined,
      ],
    ]);
    expect(boardEvents.changed).toHaveBeenCalledWith('t1');
    expect(graphRunner.personActed.mock.calls).toEqual([['t1']]);
    expect(cameBefore(graphRunner.personActed, graphRunner.askForChanges)).toBe(
      true,
    );
    expect(graphRunner.moveTask).not.toHaveBeenCalled();
    // Only an agent gets it further.
    expect(workItemTurns.gotFurther).not.toHaveBeenCalled();
  });

  it('sends one agent all of its own in one message', async () => {
    const {service, graphRunner, workItemTurns} = setup(reviewed);
    // One nobody did, and one whose agent the workflow no longer has.
    workItemTurns.doerOf.mockResolvedValueOnce(null);
    workItemTurns.doerOf.mockResolvedValueOnce('ghost');

    expect(
      await service.requestChanges('t1', {
        items: [
          {number: 1, text: 'Name it users'},
          {number: 2, text: 'Add a test'},
          {number: 1, text: 'And index it'},
        ],
        text: 'Then commit.',
      }),
    ).toEqual({told: ['Build']});

    expect(graphRunner.askForChanges.mock.calls[0]?.[1]).toEqual([
      {
        agentId: 'build',
        text: [
          'The person asks for changes on TUK-1.',
          'W1, Item 1:\nName it users',
          'W2, Item 2:\nAdd a test',
          'W1, Item 1:\nAnd index it',
          'Then commit.',
          'W1 and W2 are to do again: turn each on with start_work_item first.',
        ].join('\n\n'),
      },
    ]);
  });

  it('keeps it until work starts while the task has not, or no agent worked on it: what is about the whole task as a new work item', async () => {
    for (const changes of [
      {columnId: 'todo', lastAgentId: 'build'},
      {columnId: 'review', lastAgentId: null},
    ]) {
      const {service, graphRunner, workItemTurns, itemNow} = setup({
        ...reviewed,
        tasks: [task(1, changes)],
      });
      workItemTurns.doerOf.mockResolvedValue(null);
      graphRunner.askForChanges.mockResolvedValue([]);

      expect(
        await service.requestChanges('t1', {
          items: [{number: 1, text: 'Fix'}],
          text: 'Update the readme \nand the docs.',
        }),
      ).toEqual({told: []});

      expect(graphRunner.askForChanges.mock.calls).toEqual([['t1', []]]);
      expect(itemNow(1)).toMatchObject({status: 'todo', request: 'Fix'});
      expect(itemNow(3)).toEqual(
        item(3, {
          title: 'Update the readme',
          description: 'Update the readme \nand the docs.',
        }),
      );
    }
  });

  it('adds to what was asked before, even in the same request, and leaves one being done now going', async () => {
    const {service, itemNow} = setup({
      items: [
        item(1, {status: 'todo', request: 'Name it users'}),
        item(2, {status: 'active'}),
      ],
    });

    await service.requestChanges('t1', {
      items: [
        {number: 1, text: 'Add an index'},
        {number: 2, text: 'Use the keychain'},
        {number: 1, text: 'And a test'},
      ],
    });

    expect(itemNow(1)).toMatchObject({
      status: 'todo',
      request: 'Name it users\n\nAdd an index\n\nAnd a test',
    });
    expect(itemNow(2)).toMatchObject({
      status: 'active',
      request: 'Use the keychain',
    });
  });

  it('cuts a long first line at a word for the new work item’s title', async () => {
    const {service, workItemRepository} = setup({items: []});
    // 80 characters end inside "seventeen".
    const long =
      'one two three four five six seven eight nine ten eleven twelve thirteen seventeen eighteen';

    await service.requestChanges('t1', {text: long});

    expect(workItemRepository.createWorkItem.mock.calls).toEqual([
      [
        {
          taskId: 't1',
          title:
            'one two three four five six seven eight nine ten eleven twelve thirteen…',
          description: long,
          milestoneId: null,
          goalIds: [],
          labelIds: [],
        },
      ],
    ]);
  });

  it('only leaves them to do when an agent asks, which got it further: the task stays where it is', async () => {
    const {service, graphRunner, workItemTurns, itemNow, logged} = setup({
      tasks: [task(1, {columnId: 'review'})],
      items: [item(1, {status: 'done'})],
      sessions: [session('s-review', 'reviewer')],
    });

    expect(
      await service.requestChanges(
        't1',
        {items: [{number: 1, text: 'No test'}]},
        's-review',
      ),
    ).toEqual({told: []});

    expect(itemNow(1)).toMatchObject({status: 'todo', request: 'No test'});
    expect(logged.map(([, type, data]) => [type, data])).toEqual([
      [
        'changes_requested',
        {
          by: 'agent',
          agent: 'Reviewer',
          items: [{number: 1, text: 'No test'}],
        },
      ],
    ]);
    expect(workItemTurns.gotFurther.mock.calls).toEqual([['s-review']]);
    expect(graphRunner.personActed).not.toHaveBeenCalled();
    expect(graphRunner.askForChanges).not.toHaveBeenCalled();
  });

  it('refuses to be asked for nothing, or about a work item the task lacks, changing nothing', async () => {
    const {service, workItemRepository, graphRunner, logged} = setup({
      items: [item(1, {status: 'done'})],
    });

    for (const request of [
      {},
      {text: ' '},
      {
        items: [
          {number: 1, text: 'Fix'},
          {number: 1, text: ' '},
        ],
      },
    ]) {
      await expect(service.requestChanges('t1', request)).rejects.toStrictEqual(
        new BlankRequestError(),
      );
    }
    await expect(
      service.requestChanges('t1', {
        items: [
          {number: 1, text: 'Fix'},
          {number: 9, text: 'Fix'},
        ],
      }),
    ).rejects.toStrictEqual(new WorkItemNotFoundError(9));
    expect(workItemRepository.updateWorkItem).not.toHaveBeenCalled();
    expect(workItemRepository.createWorkItem).not.toHaveBeenCalled();
    expect(graphRunner.askForChanges).not.toHaveBeenCalled();
    expect(logged).toEqual([]);
  });

  it('refuses once the task is archived or cancelled', async () => {
    const {service, workItemRepository} = setup({
      tasks: [task(1, {archivedAt: at(1)}), task(2, {cancelledAt: at(1)})],
    });

    await expect(
      service.requestChanges('t1', {text: 'More'}),
    ).rejects.toStrictEqual(
      new TaskClosedError('TUK-1', "It's archived, and its folder is gone."),
    );
    await expect(
      service.requestChanges('t2', {text: 'More'}, 's-build'),
    ).rejects.toStrictEqual(
      new TaskClosedError('TUK-2', "It's cancelled. Restore it first."),
    );
    expect(workItemRepository.createWorkItem).not.toHaveBeenCalled();
  });
});

describe('addWorkItem', () => {
  const sessions = [session('s-build', 'build'), chat];

  it("adds a work item to the agent's own task, which got it further", async () => {
    const {service, workItemService, workItemTurns, itemNow} = setup({
      sessions,
    });

    const added = await service.addWorkItem('s-build', {
      title: 'Add an index',
      description: 'On the key.',
    });
    await service.addWorkItem('s-build', {title: 'Test it'});

    expect(added).toEqual(itemNow(3));
    expect(workItemService.addWorkItem.mock.calls).toEqual([
      ['t1', {title: 'Add an index', description: 'On the key.'}],
      ['t1', {title: 'Test it'}],
    ]);
    expect(workItemTurns.gotFurther.mock.calls).toEqual([
      ['s-build'],
      ['s-build'],
    ]);
  });

  it("refuses a project's chat, and got nothing further when it could not be added", async () => {
    const {service, workItemService, workItemTurns} = setup({sessions});

    await expect(
      service.addWorkItem('chat', {title: 'More'}),
    ).rejects.toStrictEqual(new NotAnAgentSessionError('chat'));
    expect(workItemService.addWorkItem).not.toHaveBeenCalled();
    workItemService.addWorkItem.mockRejectedValueOnce(
      new TaskNotFoundError('t1'),
    );
    await expect(
      service.addWorkItem('s-build', {title: 'More'}),
    ).rejects.toStrictEqual(new TaskNotFoundError('t1'));
    expect(workItemTurns.gotFurther).not.toHaveBeenCalled();
  });
});

describe('startWorkItem and finishWorkItem', () => {
  const sessions = [
    session('s-build', 'build'),
    // Its agent is no longer in the workflow.
    session('s-old', 'ghost'),
    chat,
  ];

  it("turn one of the task's work items on in the agent's name, and off with its note", async () => {
    const {service, workItemTurns} = setup({sessions});
    const off = {item: item(2, {status: 'active'}), asked: 'Name it users'};
    workItemTurns.finish.mockResolvedValueOnce(off);

    expect(await service.startWorkItem('s-build', 2)).toEqual(
      item(2, {status: 'active'}),
    );
    await service.startWorkItem('s-old', 1);
    expect(await service.finishWorkItem('s-build', 'Saved it.', 2)).toEqual(
      off,
    );
    await service.finishWorkItem('s-build', 'Saved it.');

    expect(workItemTurns.start.mock.calls).toEqual([
      ['s-build', 2, 'Build'],
      ['s-old', 1, 'An agent'],
    ]);
    expect(workItemTurns.finish.mock.calls).toEqual([
      ['s-build', 'Saved it.', 2],
      ['s-build', 'Saved it.', undefined],
    ]);
  });

  it("don't turn one on for a project's chat, or a task that is gone", async () => {
    const {service, workItemTurns} = setup({
      sessions: [...sessions, session('s-gone', 'build', {taskId: 't9'})],
    });

    await expect(service.startWorkItem('chat', 1)).rejects.toStrictEqual(
      new NotAnAgentSessionError('chat'),
    );
    await expect(service.startWorkItem('s-gone', 1)).rejects.toStrictEqual(
      new TaskNotFoundError('t9'),
    );
    expect(workItemTurns.start).not.toHaveBeenCalled();
  });
});

describe('stopping and continuing an agent', () => {
  it('is told to the workflow, which says how it went', async () => {
    const {service, graphRunner} = setup();
    graphRunner.continueAgent.mockResolvedValueOnce('It is gone.');

    await service.stopAgent('t1', 'build');
    expect(await service.continueAgent('t1', 'build')).toBe('It is gone.');
    expect(await service.continueAgent('t1', 'reviewer')).toBeNull();

    expect(graphRunner.stopAgent.mock.calls).toEqual([['t1', 'build']]);
    expect(graphRunner.continueAgent.mock.calls).toEqual([
      ['t1', 'build'],
      ['t1', 'reviewer'],
    ]);
  });

  it('starts the loop counts again before an agent goes on', async () => {
    const {service, graphRunner} = setup();

    await service.continueAgent('t1', 'build');

    expect(graphRunner.personActed.mock.calls).toEqual([['t1']]);
    expect(cameBefore(graphRunner.personActed, graphRunner.continueAgent)).toBe(
      true,
    );
  });

  it('is refused for a task that does not exist', async () => {
    const {service, graphRunner} = setup();
    const missing = new TaskNotFoundError('nope');

    await expect(service.stopAgent('nope', 'build')).rejects.toStrictEqual(
      missing,
    );
    await expect(service.continueAgent('nope', 'build')).rejects.toStrictEqual(
      missing,
    );
    expect(graphRunner.stopAgent).not.toHaveBeenCalled();
    expect(graphRunner.continueAgent).not.toHaveBeenCalled();
  });
});

describe('wouldLose', () => {
  it('says what its folder has that is nowhere else, and who still works', async () => {
    const {service, worktreeService} = setup({
      sessions: [
        session('s-build', 'build', {status: 'working'}),
        session('s-review', 'reviewer'),
      ],
    });
    worktreeService.leftovers.mockResolvedValue({
      uncommitted: ['a.ts'],
      commitsOnNoBranch: ['a41c7e2'],
    });

    expect(await service.wouldLose('t1')).toEqual({
      uncommitted: ['a.ts'],
      commitsOnNoBranch: ['a41c7e2'],
      working: ['Build'],
    });
    expect(worktreeService.leftovers.mock.calls).toEqual([['t1']]);
  });
});

describe('an agent pausing and resuming itself', () => {
  it('is told to the workflow', async () => {
    const {service, graphRunner} = setup({
      sessions: [session('s-build', 'build')],
    });
    graphRunner.resume.mockResolvedValueOnce('Do W1');

    await service.pauseSelf('s-build', 'the key');
    await service.pauseSelf('s-build');
    expect(await service.resumeSelf('s-build')).toBe('Do W1');
    expect(await service.resumeSelf('s-build')).toBeNull();

    expect(graphRunner.pause.mock.calls).toEqual([
      ['s-build', 'the key'],
      ['s-build', ''],
    ]);
    expect(graphRunner.resume.mock.calls).toEqual([
      ['t1', 'build', 's-build'],
      ['t1', 'build', 's-build'],
    ]);
  });

  it('is refused for a chat', async () => {
    const {service, graphRunner} = setup({sessions: [chat]});
    const refused = new NotAnAgentSessionError('chat');

    await expect(service.pauseSelf('chat')).rejects.toStrictEqual(refused);
    await expect(service.resumeSelf('chat')).rejects.toStrictEqual(refused);
    expect(graphRunner.pause).not.toHaveBeenCalled();
    expect(graphRunner.resume).not.toHaveBeenCalled();
  });
});

describe('useWorkflow', () => {
  /** Another board, with a column named Review as well. */
  const other: Workflow = {
    ...flow,
    workflow: {id: 'other', name: 'Other', ...stamped},
    columns: [
      column('o-ideas', 'Ideas', 'unstarted', 'other'),
      column('o-doing', 'Doing', 'started', 'other'),
      column('o-review', ' review ', 'started', 'other'),
      column('o-done', 'Shipped', 'done', 'other'),
    ],
  };

  it('puts each task in the column of the same name, or else the first of the same kind, with nothing left of its old workflow', async () => {
    const {service, projectRepository, taskRepository, taskNow, boardEvents} =
      setup({
        tasks: [
          task(1, {columnId: 'todo'}),
          task(2, {
            columnId: 'doing',
            lastAgentId: 'build',
            heldSends: [held],
            sendCounts: {fix: 5},
          }),
          task(3, {columnId: 'review'}),
          task(4, {columnId: 'done'}),
          task(5, {columnId: null}),
        ],
        items: [],
        workflows: [other],
      });

    await service.useWorkflow('p1', 'other');

    expect(projectRepository.updateProject.mock.calls).toEqual([
      ['p1', {workflowId: 'other'}],
    ]);
    expect(
      ['t1', 't2', 't3', 't4', 't5'].map(id => taskNow(id).columnId),
    ).toEqual(['o-ideas', 'o-doing', 'o-review', 'o-done', 'o-ideas']);
    expect(taskRepository.updateTask.mock.calls[1]).toEqual([
      't2',
      {
        columnId: 'o-doing',
        lastAgentId: null,
        heldSends: [],
        sendCounts: {},
      },
    ]);
    expect(boardEvents.changed.mock.calls).toEqual([
      ['t1'],
      ['t2'],
      ['t3'],
      ['t4'],
      ['t5'],
    ]);
  });

  it('puts a task in the first column when there is none of its kind', async () => {
    const {service, taskNow} = setup({
      tasks: [task(1, {columnId: 'review'})],
      workflows: [
        {
          ...other,
          columns: other.columns.filter(c => c.category !== 'started'),
        },
      ],
    });

    await service.useWorkflow('p1', 'other');

    expect(taskNow('t1').columnId).toBe('o-ideas');
  });

  it('is refused while agents work, have something queued or wait on an answer, naming their tasks, and changes nothing', async () => {
    const {service, projectRepository, taskRepository} = setup({
      tasks: [task(1), task(2), task(3), task(4)],
      items: [item(1, {taskId: 't3', status: 'active'})],
      sessions: [
        session('s1', 'build', {status: 'working'}),
        session('s2', 'build', {taskId: 't2', queued: [NEXT]}),
        session('s3', 'build', {taskId: 't3'}),
        session('s4', 'build', {taskId: 't4'}),
      ],
      workflows: [other],
    });

    await expect(service.useWorkflow('p1', 'other')).rejects.toStrictEqual(
      new ProjectBusyError(['TUK-1', 'TUK-2', 'TUK-3']),
    );
    expect(projectRepository.updateProject).not.toHaveBeenCalled();
    expect(taskRepository.updateTask).not.toHaveBeenCalled();
  });

  it('does nothing for the workflow it is on already, even while agents work', async () => {
    const {service, projectRepository, taskRepository} = setup({
      sessions: [session('s1', 'build', {status: 'working'})],
    });

    await service.useWorkflow('p1', 'flow');

    expect(projectRepository.updateProject).not.toHaveBeenCalled();
    expect(taskRepository.updateTask).not.toHaveBeenCalled();
  });

  it('refuses a project or a workflow that does not exist', async () => {
    const {service, projectRepository} = setup();

    await expect(service.useWorkflow('nope', 'flow')).rejects.toStrictEqual(
      new ProjectNotFoundError('nope'),
    );
    await expect(service.useWorkflow('p1', 'nope')).rejects.toStrictEqual(
      new WorkflowNotFoundError('nope'),
    );
    expect(projectRepository.updateProject).not.toHaveBeenCalled();
  });
});
