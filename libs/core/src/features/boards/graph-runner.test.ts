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
import type {TurnEnd} from '../sessions/live-session';
import type {
  SessionService,
  SessionState,
  TurnEndListener,
  TurnStartListener,
} from '../sessions/session.service';
import type {TaskService, TaskState} from '../tasks/task.service';
import type {WorktreeService} from '../tasks/worktree.service';
import {NODE_TYPES, type NodeType} from '../workflows/node-types';
import type {Workflow, WorkflowService} from '../workflows/workflow.service';
import type {AgentSessionService} from './agent-session.service';
import type {BoardEvents} from './board-events';
import {NoWorkItemSessionError} from './board.errors';
import {type EventInput, globOf, GraphRunner} from './graph-runner';
import type {Locks} from './locks';

const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};

const project: ProjectRecord = {
  id: 'p1',
  name: 'tukod',
  key: 'TUK',
  path: '/work/tukod',
  folders: [],
  baseBranch: 'dev',
  ...stamped,
};

const taskRecord: TaskRecord = {
  id: 't1',
  projectId: 'p1',
  number: 12,
  title: 'Sessions',
  goal: '',
  scope: '',
  type: 'feat',
  cancelledAt: null,
  worktreePath: '/wt/TUK-12',
  approvedAt: null,
  fromBranch: 'dev',
  ...stamped,
};

const task: TaskState = {...taskRecord, key: 'TUK-12', status: 'in_progress'};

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

const agent = (
  id: string,
  name: string,
  scope: WorkflowAgentRecord['scope'],
): WorkflowAgentRecord => ({
  id,
  workflowId: 'board',
  name,
  position: 1,
  agent: 'claude-code',
  mode: 'auto',
  model: null,
  effort: null,
  scope,
  instructions: '',
  autoCompact: null,
  ...stamped,
});

/** Build keeps a session per work item; Reviewer one for the whole task. */
const build = agent('build', 'Build', 'item');
const reviewer = agent('reviewer', 'Reviewer', 'task');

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
  columnId: string | null,
  changes: Partial<WorkItemRecord> = {},
): WorkItemRecord => ({
  id: `w${number}`,
  taskId: 't1',
  number,
  title: `Item ${number}`,
  description: '',
  columnId,
  milestoneId: null,
  goalIds: [],
  tagIds: [],
  outcome: null,
  worktreePath: `/wt/TUK-12/W${number}`,
  sendCounts: {},
  heldSend: null,
  ...stamped,
  ...changes,
});

const session = (
  id: string,
  agentId: string | null,
  workItemId: string | null,
  changes: Partial<SessionState> = {},
): SessionState => ({
  id,
  projectId: 'p1',
  taskId: 't1',
  workItemId,
  agentId,
  agent: 'claude-code',
  agentSessionId: null,
  clearedAt: null,
  mode: null,
  model: null,
  effort: null,
  autoCompact: null,
  status: 'idle',
  queued: [],
  ...stamped,
  ...changes,
});

/** A session as it is saved, as a turn's listeners hear it. */
const record = (
  id: string,
  agentId: string | null,
  workItemId: string | null,
  taskId: string | null = 't1',
): SessionRecord => ({
  id,
  projectId: 'p1',
  taskId,
  workItemId,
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

const event = (
  sessionId: string,
  seq: number,
  type: string,
  data: unknown,
  workItemId: string | null,
): SessionEventRecord => ({
  id: `${sessionId}-${seq}`,
  sessionId,
  seq,
  createdAt: new Date(seq * 1000),
  type,
  data,
  workItemId,
});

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

/** Lets every promise the mocks started settle. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

interface World {
  nodes?: WorkflowNodeRecord[];
  wires?: WireRecord[];
  columns?: ColumnRecord[];
  items?: WorkItemRecord[];
  sessions?: SessionState[];
  events?: SessionEventRecord[];
  questions?: QuestionRecord[];
  testCases?: TestCaseRecord[];
  tags?: TagRecord[];
  /** The files each work item's changes touch, by its id. */
  files?: Record<string, string[]>;
}

/**
 * Mocks that answer the way the real ones do: TUK-12's board has `columns`,
 * Build and Reviewer, and the graph of `nodes` and `wires`; its work items
 * are `items`, saved as they change. Each work item's story is made the
 * first time it's asked for, and what is logged in it is in its events.
 */
function setup({
  nodes = [],
  wires = [],
  columns: boardColumns = columns,
  items = [item(1, 'doing'), item(2, 'todo')],
  sessions = [],
  events = [],
  questions = [],
  testCases = [],
  tags = [],
  files = {},
}: World = {}) {
  let saved = [...items];
  const log = [...events];
  const stories: SessionState[] = [];
  const logged: Array<[string, string, unknown]> = [];
  const board: Workflow = {
    workflow: {
      id: 'board',
      name: 'Board',
      taskId: 't1',
      copiedFromId: null,
      ...stamped,
    },
    columns: boardColumns,
    agents: [build, reviewer],
    nodes,
    wires,
  };
  const projectRepository = {
    getProject: vi
      .fn<ProjectRepository['getProject']>()
      .mockImplementation(id => Promise.resolve(id === 'p1' ? project : null)),
  };
  const taskRepository = {
    getTask: vi
      .fn<TaskRepository['getTask']>()
      .mockImplementation(id =>
        Promise.resolve(id === 't1' ? taskRecord : null),
      ),
  };
  const workItemRepository = {
    getWorkItem: vi
      .fn<WorkItemRepository['getWorkItem']>()
      .mockImplementation(id =>
        Promise.resolve(saved.find(i => i.id === id) ?? null),
      ),
    getWorkItemByNumber: vi
      .fn<WorkItemRepository['getWorkItemByNumber']>()
      .mockImplementation((taskId, number) =>
        Promise.resolve(
          saved.find(i => i.taskId === taskId && i.number === number) ?? null,
        ),
      ),
    listWorkItemsByTask: vi
      .fn<WorkItemRepository['listWorkItemsByTask']>()
      .mockImplementation(taskId =>
        Promise.resolve(
          saved
            .filter(i => i.taskId === taskId)
            .sort((a, b) => a.number - b.number),
        ),
      ),
    updateWorkItem: vi
      .fn<WorkItemRepository['updateWorkItem']>()
      .mockImplementation((id, changes) => {
        const found = saved.some(i => i.id === id);
        saved = saved.map(i => (i.id === id ? {...i, ...changes} : i));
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
        Promise.resolve(questions.filter(q => q.taskId === taskId)),
      ),
    listQuestionsByWorkItem: vi
      .fn<QuestionRepository['listQuestionsByWorkItem']>()
      .mockImplementation(id =>
        Promise.resolve(questions.filter(q => q.workItemId === id)),
      ),
  };
  const taskService = {
    getTask: vi
      .fn<TaskService['getTask']>()
      .mockImplementation(id => Promise.resolve(id === 't1' ? task : null)),
  };
  const workflowService = {
    getBoard: vi
      .fn<WorkflowService['getBoard']>()
      .mockImplementation(taskId =>
        Promise.resolve(taskId === 't1' ? board : null),
      ),
    listBoardColumns: vi
      .fn<WorkflowService['listBoardColumns']>()
      .mockImplementation(taskId =>
        Promise.resolve(taskId === 't1' ? boardColumns : []),
      ),
  };
  const turnStarts = new Set<TurnStartListener>();
  const turnEnds = new Set<TurnEndListener>();
  const tiedTo = (sessionId: string) =>
    [...sessions, ...stories].find(s => s.id === sessionId)?.workItemId ?? null;
  const sessionService = {
    onTurnStart: vi
      .fn<SessionService['onTurnStart']>()
      .mockImplementation(listener => {
        turnStarts.add(listener);
        return () => {
          turnStarts.delete(listener);
        };
      }),
    told: vi.fn<SessionService['told']>().mockResolvedValue(),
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
          log
            .filter(e => e.sessionId === sessionId && types.includes(e.type))
            .at(-1) ?? null,
        ),
      ),
    log: vi
      .fn<SessionService['log']>()
      .mockImplementation((sessionId, type, data, workItemId) => {
        logged.push([sessionId, type, data]);
        const saved = event(
          sessionId,
          log.length + 1,
          type,
          data,
          workItemId ?? tiedTo(sessionId),
        );
        log.push(saved);
        return Promise.resolve(saved);
      }),
    listWorkItemSessions: vi
      .fn<SessionService['listWorkItemSessions']>()
      .mockImplementation(id =>
        Promise.resolve(
          [...sessions, ...stories].filter(s => s.workItemId === id),
        ),
      ),
    listWorkItemEvents: vi
      .fn<SessionService['listWorkItemEvents']>()
      .mockImplementation(id =>
        Promise.resolve(log.filter(e => e.workItemId === id)),
      ),
  };
  const agentSessionService = {
    send: vi
      .fn<AgentSessionService['send']>()
      .mockImplementation((_task, named, about) => {
        if (named.scope === 'item' && about === null) {
          return Promise.reject(new NoWorkItemSessionError(0));
        }
        return Promise.resolve(
          session(
            `${named.id}-session`,
            named.id,
            named.scope === 'item' ? (about?.id ?? null) : null,
          ),
        );
      }),
    // Like the real ones: each block as it is now, and no item block
    // without a work item.
    contextBlocks: vi
      .fn<AgentSessionService['contextBlocks']>()
      .mockImplementation((_task, about) =>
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
    storyOf: vi.fn<AgentSessionService['storyOf']>().mockImplementation(of => {
      let story = stories.find(s => s.workItemId === of.id);
      if (!story) {
        story = session(`story-${of.id}`, null, of.id);
        stories.push(story);
      }
      return Promise.resolve(story);
    }),
  };
  const worktreeService = {
    snapshotFor: vi
      .fn<WorktreeService['snapshotFor']>()
      .mockResolvedValue(undefined),
    itemFiles: vi
      .fn<WorktreeService['itemFiles']>()
      .mockImplementation(id =>
        files[id]
          ? Promise.resolve(files[id])
          : Promise.reject(new Error('The work item is gone.')),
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
  return {
    runner,
    workItemRepository,
    sessionService,
    agentSessionService,
    worktreeService,
    boardEvents,
    locks,
    logged,
    turnStarts,
    turnEnds,
    /** The work item as it is saved now. */
    itemNow: (number: number) =>
      saved.find(i => i.number === number) as WorkItemRecord,
    /** What each Send sent, in order. */
    sentTexts: () => agentSessionService.send.mock.calls.map(call => call[3]),
    /** Ends a turn of the session, and lets what it sets off settle. */
    endTurn: async (
      of: SessionRecord,
      workItemId: string | null,
      end: TurnEnd,
    ) => {
      for (const listener of turnEnds) listener(of, workItemId, end);
      await settle();
    },
  };
}

/**
 * What a condition decides for an On item moved event with `input`: the
 * board sends "yes" on its true way out and "no" on its false one.
 */
async function decide(
  condition: WorkflowNodeRecord,
  input: Partial<EventInput> = {},
  world: World = {},
): Promise<string[]> {
  const {runner, sentTexts} = setup({
    ...world,
    nodes: [
      node('moved', 'item_moved'),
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
  await runner.fire('t1', 'item_moved', {item: item(1, 'doing'), ...input});
  return sentTexts();
}

afterEach(() => {
  vi.useRealTimers();
});

describe('events', () => {
  it('runs only the chains of the event that happened, each whole before the next, in the order their events were made', async () => {
    const {runner, sentTexts} = setup({
      nodes: [
        node('moved-a', 'item_moved'),
        node('in-doing', 'column_is', {columnId: 'doing', which: 'in'}),
        send('first', 'First'),
        node('commented', 'comment_added'),
        send('comment', 'Comment'),
        node('moved-b', 'item_moved'),
        send('second', 'Second'),
      ],
      wires: [
        wire('moved-b', 'second'),
        wire('moved-a', 'in-doing'),
        wire('in-doing', 'first', 'true'),
        wire('commented', 'comment'),
      ],
    });

    await runner.fire('t1', 'item_moved', {item: item(1, 'doing')});

    expect(sentTexts()).toEqual(['First', 'Second']);
  });

  it('reads the work item as it is now, not as the event first saw it, and runs nothing for one that is gone', async () => {
    const {runner, sentTexts} = setup({
      items: [item(1, 'review')],
      nodes: [
        node('moved', 'item_moved'),
        send('seen', 'Seen', 'reviewer'),
        node('in-review', 'column_is', {columnId: 'review', which: 'in'}),
        send('tell', 'In review'),
      ],
      wires: [
        wire('moved', 'seen'),
        wire('moved', 'in-review'),
        wire('in-review', 'tell', 'true'),
      ],
    });

    await runner.fire('t1', 'item_moved', {item: item(1, 'todo')});
    await runner.fire('t1', 'item_moved', {item: item(9, 'review')});

    expect(sentTexts()).toEqual(['Seen', 'In review']);
  });

  it('keeps the way a work item went in its story: the nodes it went through, in the order they ran', async () => {
    const {runner, logged} = setup({
      nodes: [
        node('moved-a', 'item_moved'),
        node('to-doing', 'column_is', {columnId: 'doing', which: 'to'}),
        send('tell', 'Tell'),
        node('start', 'start'),
        node('moved-b', 'item_moved'),
        node('by-agent', 'moved_by', {by: 'agent'}),
        send('never', 'Never'),
      ],
      wires: [
        wire('moved-a', 'to-doing'),
        wire('to-doing', 'tell', 'true'),
        wire('moved-b', 'by-agent'),
        wire('by-agent', 'never', 'true'),
        wire('start', 'never'),
      ],
    });

    await runner.fire('t1', 'item_moved', {
      item: item(1, 'doing'),
      from: 'todo',
      to: 'doing',
      by: 'person',
    });

    expect(logged).toEqual([
      [
        'story-w1',
        'workflow_ran',
        {
          event: 'item_moved',
          nodes: ['moved-a', 'to-doing', 'tell', 'moved-b', 'by-agent'],
        },
      ],
    ]);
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

    await runner.fire('t1', 'session_finished', {
      item: item(1, 'doing'),
      agentId: 'reviewer',
    });

    expect(logged).toEqual([
      [
        'story-w1',
        'workflow_ran',
        {event: 'session_finished', nodes: ['anyone', 'tell']},
      ],
    ]);
  });

  it('keeps no way for an event that went through no node but events, one for no work item, or a check', async () => {
    const {runner, logged} = setup({
      nodes: [
        node('start', 'start', {columnId: 'todo'}),
        send('go', 'Go'),
        node('commented', 'comment_added'),
        node('end', 'end'),
        send('sum', 'Sum up', 'reviewer'),
        node('before', 'before_item_moved'),
        node('to-done', 'column_is', {columnId: 'done', which: 'to'}),
      ],
      wires: [
        wire('start', 'go'),
        wire('end', 'sum'),
        wire('before', 'to-done'),
      ],
    });

    await runner.fire('t1', 'start', {item: item(1, 'doing')});
    await runner.fire('t1', 'comment_added', {item: item(1, 'doing')});
    await runner.fire('t1', 'end', {item: null});
    await runner.checkMove(item(1, 'doing'), 'done', 'person');
    await runner.refusals(item(1, 'doing'), 'person');

    expect(logged).toEqual([]);
  });

  it("runs a work item's events one after another, under its own lock", async () => {
    const {runner, agentSessionService, locks, sentTexts} = setup({
      nodes: [node('commented', 'comment_added'), send('tell', '{comment}')],
      wires: [wire('commented', 'tell')],
    });
    let release!: () => void;
    agentSessionService.send.mockImplementationOnce(
      (_task, named, about) =>
        new Promise(resolve => {
          release = () => resolve(session('s', named.id, about?.id ?? null));
        }),
    );

    const first = runner.fire('t1', 'comment_added', {
      item: item(1, 'doing'),
      values: {comment: 'one'},
    });
    const second = runner.fire('t1', 'comment_added', {
      item: item(1, 'doing'),
      values: {comment: 'two'},
    });
    await settle();
    expect(sentTexts()).toEqual(['one']);
    release();
    await Promise.all([first, second]);

    expect(sentTexts()).toEqual(['one', 'two']);
    expect(locks.run.mock.calls.map(call => call[0])).toEqual([
      'graph:w1',
      'graph:w1',
    ]);
  });
});

describe('Start', () => {
  const board = (columnId: string | null) => ({
    nodes: [
      node('start', 'start', {columnId}),
      send('go', 'Go W{item.number}'),
    ],
    wires: [wire('start', 'go')],
  });

  it('passes on only a work item in the column it watches', async () => {
    const {runner, sentTexts} = setup({
      ...board('review'),
      items: [item(1, 'todo'), item(2, 'review')],
    });

    await runner.fire('t1', 'start', {item: item(1, 'todo')});
    expect(sentTexts()).toEqual([]);
    await runner.fire('t1', 'start', {item: item(2, 'review')});
    expect(sentTexts()).toEqual(['Go W2']);
  });

  it('watches the first column of work not started when it is set to none', async () => {
    const {runner, sentTexts} = setup({
      ...board(null),
      columns: [
        column('triage', 'Triage', 'started', 'red'),
        column('todo', 'To do', 'unstarted', 'gray'),
        column('later', 'Later', 'unstarted', 'gray'),
        column('done', 'Done', 'done', 'green'),
      ],
      items: [item(1, 'triage'), item(2, 'todo'), item(3, 'later')],
    });

    for (const [number, at] of [
      [1, 'triage'],
      [2, 'todo'],
      [3, 'later'],
    ] as const) {
      await runner.fire('t1', 'start', {item: item(number, at)});
    }

    expect(sentTexts()).toEqual(['Go W2']);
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

      await runner.fire('t1', type, {
        item: item(1, 'doing'),
        agentId: 'reviewer',
      });
      expect(sentTexts()).toEqual([]);
      await runner.fire('t1', type, {item: item(1, 'doing'), agentId: 'build'});
      expect(sentTexts()).toEqual(['Heard']);
    });

    it('passes on what any agent says when it is set to none', async () => {
      const {runner, sentTexts} = setup(world(null));

      await runner.fire('t1', type, {
        item: item(1, 'doing'),
        agentId: 'reviewer',
      });

      expect(sentTexts()).toEqual(['Heard']);
    });
  },
);

describe('the wires', () => {
  it('follow a condition out of its true or its false way', async () => {
    const inDoing = node('c', 'column_is', {columnId: 'doing', which: 'in'});

    expect(await decide(inDoing, {}, {items: [item(1, 'doing')]})).toEqual([
      'yes',
    ]);
    expect(await decide(inDoing, {}, {items: [item(1, 'todo')]})).toEqual([
      'no',
    ]);
  });

  it('run a node two wires lead into once for each event, when either or both are true', async () => {
    const world: World = {
      nodes: [
        node('moved', 'item_moved'),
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
    };
    const {runner, sentTexts} = setup(world);
    const moved = (to: string, by: 'person' | 'workflow') =>
      runner.fire('t1', 'item_moved', {
        item: item(1, 'doing'),
        from: 'doing',
        to,
        by,
      });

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
        node('a', 'comment_added'),
        node('b', 'comment_added'),
        send('tell', 'Tell'),
      ],
      wires: [wire('a', 'tell'), wire('b', 'tell')],
    });

    await runner.fire('t1', 'comment_added', {item: item(1, 'doing')});
    await runner.fire('t1', 'comment_added', {item: item(1, 'doing')});

    expect(sentTexts()).toEqual(['Tell', 'Tell']);
  });

  it('go on past conditions in a row only while each is true', async () => {
    const {runner, sentTexts} = setup({
      nodes: [
        node('moved', 'item_moved'),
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
    const moved = (to: string, by: 'person' | 'workflow') =>
      runner.fire('t1', 'item_moved', {
        item: item(1, 'doing'),
        from: 'doing',
        to,
        by,
      });

    await moved('done', 'workflow');
    await moved('review', 'person');
    expect(sentTexts()).toEqual([]);
    await moved('done', 'person');
    expect(sentTexts()).toEqual(['Tell']);
  });
});

describe('conditions', () => {
  it('Column is: where the work item is now', async () => {
    const inDoing = node('c', 'column_is', {columnId: 'doing', which: 'in'});

    expect(
      await decide(
        inDoing,
        {from: 'doing', to: 'done'},
        {items: [item(1, 'doing')]},
      ),
    ).toEqual(['yes']);
    expect(
      await decide(
        inDoing,
        {from: 'todo', to: 'doing'},
        {items: [item(1, 'todo')]},
      ),
    ).toEqual(['no']);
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
    const byAgent = node('c', 'moved_by', {by: 'agent'});

    expect(await decide(byAgent, {by: 'agent'})).toEqual(['yes']);
    expect(await decide(byAgent, {by: 'person'})).toEqual(['no']);
    expect(await decide(byAgent, {})).toEqual(['no']);
  });

  it('Agent is: which named agent the event came from', async () => {
    const isBuild = node('c', 'agent_is', {agentId: 'build'});

    expect(await decide(isBuild, {agentId: 'build'})).toEqual(['yes']);
    expect(await decide(isBuild, {agentId: 'reviewer'})).toEqual(['no']);
    expect(await decide(isBuild, {})).toEqual(['no']);
  });

  describe('Item is', () => {
    const states = ['working', 'idle', 'waiting', 'stuck'] as const;
    /** Which states the work item is in, of the four, as `world` has it. */
    const stateIn = async (world: World) => {
      const found: string[] = [];
      for (const state of states) {
        const said = await decide(node('c', 'item_is', {state}), {}, world);
        if (said[0] === 'yes') found.push(state);
      }
      return found;
    };
    const build1 = (changes: Partial<SessionState> = {}) =>
      session('s-build', 'build', 'w1', changes);

    it('working while one of its agents is on a turn or has one queued', async () => {
      expect(await stateIn({sessions: [build1({status: 'working'})]})).toEqual([
        'working',
      ]);
      expect(await stateIn({sessions: [build1({queued: ['Next']})]})).toEqual([
        'working',
      ]);
    });

    it('idle when its agents are doing nothing, or none has worked on it', async () => {
      expect(await stateIn({sessions: [build1()]})).toEqual(['idle']);
      expect(await stateIn({})).toEqual(['idle']);
    });

    it('waiting while an agent waits on the person, a question of it is open, or a stopped loop holds a send', async () => {
      expect(await stateIn({sessions: [build1({status: 'waiting'})]})).toEqual([
        'waiting',
      ]);
      expect(
        await stateIn({
          sessions: [build1()],
          questions: [question(1, 's-build', 'w1')],
        }),
      ).toEqual(['waiting']);
      expect(
        await stateIn({
          items: [
            item(1, 'doing', {
              heldSend: {
                nodeId: 'fix',
                agentId: 'build',
                text: 'Fix it',
                at: '2026-12-02T10:00:00.000Z',
              },
            }),
          ],
          sessions: [build1({status: 'working'})],
        }),
      ).toEqual(['waiting']);
      expect(
        await stateIn({
          sessions: [build1()],
          questions: [question(1, 's-build', 'w1', true)],
        }),
      ).toEqual(['idle']);
    });

    it('stuck when an agent got stuck and nothing was sent to it since', async () => {
      const stuck = event('story-w1', 1, 'turn_stuck', {message: 'x'}, 'w1');
      const prompt = event('s-build', 2, 'prompt', {text: 'Again'}, 'w1');

      expect(await stateIn({sessions: [build1()], events: [stuck]})).toEqual([
        'stuck',
      ]);
      expect(
        await stateIn({sessions: [build1()], events: [stuck, prompt]}),
      ).toEqual(['idle']);
    });
  });

  it('Test cases pass: all of them, or at least as many as it is set to', async () => {
    const testCases = [
      testCase('w1', 1, 'passed'),
      testCase('w1', 2, 'failed'),
      testCase('w1', 3, 'passed'),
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

  it('Has tag: by its name, whatever its case', async () => {
    const world: World = {
      items: [item(1, 'doing', {tagIds: ['ui', 'db']})],
      tags: [tag('ui', 'UI'), tag('db', 'Database')],
    };

    expect(
      await decide(node('c', 'has_tag', {tag: 'database'}), {}, world),
    ).toEqual(['yes']);
    expect(
      await decide(node('c', 'has_tag', {tag: ' DATABASE '}), {}, world),
    ).toEqual(['yes']);
    expect(
      await decide(node('c', 'has_tag', {tag: 'auth'}), {}, world),
    ).toEqual(['no']);
    expect(
      await decide(
        node('c', 'has_tag', {tag: 'database'}),
        {},
        {
          tags: world.tags,
        },
      ),
    ).toEqual(['no']);
  });

  it('Touches files: a file its changes touch matches the pattern', async () => {
    const world: World = {
      files: {w1: ['src/db/schema.ts', 'docs/notes.md']},
    };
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

  it('Column has room: fewer work items than it is set to in the column, not counting this one', async () => {
    const room = node('c', 'column_has_room', {columnId: 'doing', max: 2});

    expect(
      await decide(room, {}, {items: [item(1, 'doing'), item(2, 'doing')]}),
    ).toEqual(['yes']);
    expect(
      await decide(
        room,
        {},
        {items: [item(1, 'doing'), item(2, 'doing'), item(3, 'doing')]},
      ),
    ).toEqual(['no']);
    expect(
      await decide(
        room,
        {},
        {items: [item(1, 'todo'), item(2, 'doing'), item(3, 'doing')]},
      ),
    ).toEqual(['no']);
  });
});

describe('globOf', () => {
  const matches = (pattern: string, paths: string[]) =>
    paths.map(globOf(pattern));

  it('takes `**` as any folders, none included', () => {
    expect(
      matches('src/db/**', [
        'src/db/schema.ts',
        'src/db/migrations/0001.sql',
        'src/dbx/schema.ts',
        'lib/src/db/schema.ts',
      ]),
    ).toEqual([true, true, false, false]);
    expect(
      matches('src/**/*.ts', ['src/a.ts', 'src/x/y/a.ts', 'src/a.tsx']),
    ).toEqual([true, true, false]);
  });

  it('takes `*` as anything but a slash', () => {
    expect(matches('src/*.ts', ['src/a.ts', 'src/x/a.ts'])).toEqual([
      true,
      false,
    ]);
  });

  it("matches a pattern with no slash against a file's name, in any folder", () => {
    expect(
      matches('*.sql', [
        'schema.sql',
        'db/migrations/0001.sql',
        'schema.sql.bak',
        'db/sql',
      ]),
    ).toEqual([true, true, false, false]);
  });

  it('takes `?` as one character, but not a slash', () => {
    expect(matches('W?.md', ['W1.md', 'docs/W2.md', 'W10.md', 'W.md'])).toEqual(
      [true, true, false, false],
    );
    expect(matches('a?b', ['a/b', 'axb'])).toEqual([false, true]);
  });

  it('takes other signs as they are, and a leading ./ or backslashes as a plain path', () => {
    expect(matches('a+b.ts', ['a+b.ts', 'aab.ts'])).toEqual([true, false]);
    expect(matches('*.ts', ['ats'])).toEqual([false]);
    expect(matches('./src/db/**', ['src/db/a.ts'])).toEqual([true]);
    expect(matches('src\\db\\**', ['src/db/a.ts'])).toEqual([true]);
  });
});

describe('Send', () => {
  it("fills in the work item's, the task's and the move's blanks, leaving others as they are", async () => {
    const {runner, sentTexts} = setup({
      items: [item(1, 'todo')],
      nodes: [
        node('moved', 'item_moved'),
        send(
          'tell',
          'W{item.number} "{item.title}" of {task.key} went from {from} to {to}, by {by}. {nope}',
        ),
      ],
      wires: [wire('moved', 'tell')],
    });

    await runner.moveItem(item(1, 'todo'), 'doing', 'person');

    expect(sentTexts()).toEqual([
      'W1 "Item 1" of TUK-12 went from To do to In progress, by person. {nope}',
    ]);
  });

  it("fills in the event's own values, like a comment, and sends it to the named agent as the workflow's", async () => {
    const {runner, agentSessionService, boardEvents} = setup({
      nodes: [
        node('commented', 'comment_added'),
        send('tell', 'The person said: {comment}', 'reviewer'),
      ],
      wires: [wire('commented', 'tell')],
    });

    const shot = {mimeType: 'image/png', data: 'iVBORw0KGgo='};
    await runner.fire('t1', 'comment_added', {
      item: item(1, 'doing'),
      values: {comment: 'Use the keychain.'},
      images: [shot],
    });

    expect(agentSessionService.send.mock.calls).toEqual([
      [
        task,
        reviewer,
        expect.objectContaining({id: 'w1', number: 1}),
        'The person said: Use the keychain.',
        {from: 'Workflow', nodeId: 'tell'},
        [shot],
      ],
    ]);
    expect(boardEvents.changed).toHaveBeenCalledWith('t1');
  });

  it('sends nothing to an agent that keeps a session per work item for an event with no work item', async () => {
    const {runner, agentSessionService, workItemRepository} = setup({
      nodes: [
        node('end', 'end'),
        send('clean', 'Clean up'),
        send('sum', 'Sum up {task.title}', 'reviewer'),
      ],
      wires: [wire('end', 'clean'), wire('end', 'sum')],
    });

    await runner.fire('t1', 'end', {item: null});

    expect(agentSessionService.send.mock.calls).toEqual([
      [
        task,
        reviewer,
        null,
        'Sum up Sessions',
        {from: 'Workflow', nodeId: 'sum'},
        [],
      ],
    ]);
    expect(workItemRepository.updateWorkItem).not.toHaveBeenCalled();
  });

  it('counts how many times each Send sent for each work item', async () => {
    const {runner, itemNow} = setup({
      nodes: [
        node('commented', 'comment_added'),
        send('a', 'A'),
        send('b', 'B', 'reviewer'),
      ],
      wires: [wire('commented', 'a'), wire('commented', 'b')],
    });

    await runner.fire('t1', 'comment_added', {item: item(1, 'doing')});
    await runner.fire('t1', 'comment_added', {item: item(1, 'doing')});
    await runner.fire('t1', 'comment_added', {item: item(2, 'todo')});

    expect(itemNow(1).sendCounts).toEqual({a: 2, b: 2});
    expect(itemNow(2).sendCounts).toEqual({a: 1, b: 1});
  });
});

describe('Send blocks', () => {
  it("fills a message's project, rules, task and item blocks as they are now, asking only when it has them", async () => {
    const {runner, sentTexts, agentSessionService} = setup({
      nodes: [
        node('commented', 'comment_added'),
        send('full', '{project}|{rules}|{task}|{item}|Do W{item.number}.'),
        send('bare', 'Just {comment}', 'reviewer'),
      ],
      wires: [wire('commented', 'full'), wire('commented', 'bare')],
    });

    await runner.fire('t1', 'comment_added', {
      item: item(1, 'doing'),
      values: {comment: 'this'},
    });

    expect(sentTexts()).toEqual([
      '# Project: tukod|# Rules of tukod|# Task TUK-12: Sessions|# W1 of TUK-12|Do W1.',
      'Just this',
    ]);
    expect(agentSessionService.contextBlocks.mock.calls).toEqual([
      [task, expect.objectContaining({id: 'w1'})],
    ]);
  });
});

describe('Clear session', () => {
  it("clears the named agent's session for the work item before what comes after it", async () => {
    const {runner, agentSessionService} = setup({
      items: [item(1, 'todo')],
      nodes: [
        node('moved', 'item_moved'),
        node('clear', 'clear_session', {agentId: 'reviewer'}),
        send('tell', 'Review W{item.number}.', 'reviewer'),
      ],
      wires: [wire('moved', 'clear'), wire('clear', 'tell')],
    });

    await runner.moveItem(item(1, 'todo'), 'doing', 'person');

    expect(agentSessionService.clearSession.mock.calls).toEqual([
      [reviewer, expect.objectContaining({id: 'w1'})],
    ]);
    expect(
      agentSessionService.clearSession.mock.invocationCallOrder[0],
    ).toBeLessThan(
      agentSessionService.send.mock.invocationCallOrder[0] ?? Number.NaN,
    );
  });

  it('clears nothing without a named agent, or one the board lacks, and goes on all the same', async () => {
    const {runner, agentSessionService, sentTexts} = setup({
      items: [item(1, 'todo')],
      nodes: [
        node('moved', 'item_moved'),
        node('clear', 'clear_session'),
        node('ghost', 'clear_session', {agentId: 'ghost'}),
        send('tell', 'Go on.'),
      ],
      wires: [
        wire('moved', 'clear'),
        wire('clear', 'ghost'),
        wire('ghost', 'tell'),
      ],
    });

    await runner.moveItem(item(1, 'todo'), 'doing', 'person');

    expect(agentSessionService.clearSession).not.toHaveBeenCalled();
    expect(sentTexts()).toEqual(['Go on.']);
  });

  it('clears nothing while only checking a move', async () => {
    const {runner, agentSessionService} = setup({
      items: [item(1, 'doing')],
      nodes: [
        node('before', 'before_item_moved'),
        node('clear', 'clear_session', {agentId: 'build'}),
      ],
      wires: [wire('before', 'clear')],
    });

    expect(await runner.checkMove(item(1, 'doing'), 'done', 'person')).toBe(
      null,
    );
    expect(agentSessionService.clearSession).not.toHaveBeenCalled();
  });
});

describe('loops', () => {
  const world: World = {
    nodes: [
      node('commented', 'comment_added'),
      send('again', 'Again: {comment}'),
    ],
    wires: [wire('commented', 'again')],
  };
  const comment = (
    runner: GraphRunner,
    times: number,
    from = 1,
  ): Promise<void> =>
    Array.from({length: times}, (_, n) => n + from).reduce<Promise<void>>(
      (before, n) =>
        before.then(() =>
          runner.fire('t1', 'comment_added', {
            item: item(1, 'doing'),
            values: {comment: String(n)},
          }),
        ),
      Promise.resolve(),
    );

  it("holds back a Send's sixth send for a work item, says so in its story, and sends nothing", async () => {
    vi.useFakeTimers({toFake: ['Date']});
    vi.setSystemTime(new Date('2026-12-02T10:00:00.000Z'));
    const {runner, sentTexts, itemNow, logged, boardEvents} = setup(world);

    await comment(runner, 6);

    expect(sentTexts()).toEqual([
      'Again: 1',
      'Again: 2',
      'Again: 3',
      'Again: 4',
      'Again: 5',
    ]);
    expect(itemNow(1).heldSend).toEqual({
      nodeId: 'again',
      agentId: 'build',
      text: 'Again: 6',
      at: '2026-12-02T10:00:00.000Z',
    });
    expect(itemNow(1).sendCounts).toEqual({again: 5});
    const ran = [
      'story-w1',
      'workflow_ran',
      {event: 'comment_added', nodes: ['commented', 'again']},
    ];
    expect(logged).toEqual([
      ...Array.from({length: 5}, () => ran),
      ['story-w1', 'loop_stopped', {agent: 'Build', rounds: 5}],
      ran,
    ]);
    expect(boardEvents.changed).toHaveBeenLastCalledWith('t1');
  });

  it('starts counting again once the person steps in', async () => {
    const {runner, sentTexts, itemNow, workItemRepository} = setup(world);
    await comment(runner, 5);

    await runner.personActed('w1');
    await comment(runner, 1, 6);

    expect(workItemRepository.updateWorkItem).toHaveBeenCalledWith('w1', {
      sendCounts: {},
    });
    expect(sentTexts()).toHaveLength(6);
    expect(sentTexts().at(-1)).toBe('Again: 6');
    expect(itemNow(1).heldSend).toBeNull();
    expect(itemNow(1).sendCounts).toEqual({again: 1});
  });

  it('keep going sends what was held back, counted as the first of five more', async () => {
    const {runner, sentTexts, itemNow, agentSessionService, boardEvents} =
      setup(world);
    await comment(runner, 6);
    agentSessionService.send.mockClear();

    await runner.keepGoing('w1');

    expect(agentSessionService.send.mock.calls).toEqual([
      [
        task,
        build,
        expect.objectContaining({id: 'w1'}),
        'Again: 6',
        {from: 'Workflow', nodeId: 'again'},
        [],
      ],
    ]);
    expect(itemNow(1).heldSend).toBeNull();
    expect(itemNow(1).sendCounts).toEqual({again: 1});
    expect(boardEvents.changed).toHaveBeenLastCalledWith('t1');
    await comment(runner, 5, 7);
    expect(sentTexts()).toEqual([
      'Again: 6',
      'Again: 7',
      'Again: 8',
      'Again: 9',
      'Again: 10',
    ]);
    expect(itemNow(1).heldSend?.text).toBe('Again: 11');
  });

  it('holds back the pictures with the text, and keep going sends them', async () => {
    const {runner, itemNow, agentSessionService} = setup(world);
    const shot = {mimeType: 'image/png', data: 'iVBORw0KGgo='};
    await comment(runner, 5);
    await runner.fire('t1', 'comment_added', {
      item: item(1, 'doing'),
      values: {comment: '6'},
      images: [shot],
    });
    expect(itemNow(1).heldSend?.images).toEqual([shot]);
    agentSessionService.send.mockClear();

    await runner.keepGoing('w1');

    expect(agentSessionService.send.mock.calls).toEqual([
      [
        task,
        build,
        expect.objectContaining({id: 'w1'}),
        'Again: 6',
        {from: 'Workflow', nodeId: 'again'},
        [shot],
      ],
    ]);
  });

  it('stop here drops what was held back and sends nothing', async () => {
    const {runner, itemNow, agentSessionService, boardEvents} = setup(world);
    await comment(runner, 6);
    agentSessionService.send.mockClear();
    boardEvents.changed.mockClear();

    await runner.stopHere('w1');

    expect(itemNow(1).heldSend).toBeNull();
    expect(itemNow(1).sendCounts).toEqual({});
    expect(agentSessionService.send).not.toHaveBeenCalled();
    expect(boardEvents.changed).toHaveBeenCalledWith('t1');
  });

  it('keep going and stop here do nothing when nothing is held back', async () => {
    const {runner, agentSessionService, workItemRepository} = setup(world);

    await runner.keepGoing('w1');
    await runner.stopHere('w1');

    expect(agentSessionService.send).not.toHaveBeenCalled();
    expect(workItemRepository.updateWorkItem).not.toHaveBeenCalled();
  });
});

describe('Move', () => {
  /** On item moved into In progress, tells Build where it came from. */
  const toldOnMove = [
    node('moved', 'item_moved'),
    send('told', 'Moved from {from} to {to} by {by}'),
  ];
  const toldWire = wire('moved', 'told');

  it('moves this work item, logs it in its story, and then runs the On item moved chains', async () => {
    const {runner, itemNow, logged, sentTexts, boardEvents} = setup({
      items: [item(1, 'todo')],
      nodes: [
        node('start', 'start', {columnId: 'todo'}),
        node('go', 'move', {columnId: 'doing', target: 'this'}),
        ...toldOnMove,
      ],
      wires: [wire('start', 'go'), toldWire],
    });

    await runner.fire('t1', 'start', {item: item(1, 'todo')});

    expect(itemNow(1).columnId).toBe('doing');
    expect(logged).toEqual([
      [
        'story-w1',
        'moved',
        {
          from: 'To do',
          to: 'In progress',
          colors: {from: 'gray', to: 'amber'},
          by: 'workflow',
        },
      ],
      [
        'story-w1',
        'workflow_ran',
        {event: 'item_moved', nodes: ['moved', 'told']},
      ],
      ['story-w1', 'workflow_ran', {event: 'start', nodes: ['start', 'go']}],
    ]);
    expect(sentTexts()).toEqual([
      'Moved from To do to In progress by workflow',
    ]);
    expect(boardEvents.changed).toHaveBeenCalledWith('t1');
  });

  it('moves the next work item waiting in the column it names, or in the first not started', async () => {
    const world = (fromColumnId: string | null): World => ({
      items: [
        item(1, 'doing'),
        item(2, 'review'),
        item(3, 'review'),
        item(4, 'todo'),
        item(5, 'todo'),
      ],
      nodes: [
        node('moved', 'item_moved'),
        node('to-done', 'column_is', {columnId: 'done', which: 'to'}),
        node('next', 'move', {columnId: 'doing', target: 'next', fromColumnId}),
      ],
      wires: [wire('moved', 'to-done'), wire('to-done', 'next', 'true')],
    });
    const named = setup(world('review'));
    const unset = setup(world(null));

    await named.runner.moveItem(item(1, 'doing'), 'done', 'person');
    await unset.runner.moveItem(item(1, 'doing'), 'done', 'person');

    expect([2, 3, 4, 5].map(n => named.itemNow(n).columnId)).toEqual([
      'doing',
      'review',
      'todo',
      'todo',
    ]);
    expect([2, 3, 4, 5].map(n => unset.itemNow(n).columnId)).toEqual([
      'review',
      'review',
      'doing',
      'todo',
    ]);
  });

  it('moves a work item by its number', async () => {
    const {runner, itemNow} = setup({
      items: [item(1, 'doing'), item(2, 'todo'), item(3, 'todo')],
      nodes: [
        node('commented', 'comment_added'),
        node('three', 'move', {
          columnId: 'review',
          target: 'number',
          number: 3,
        }),
        node('nine', 'move', {columnId: 'review', target: 'number', number: 9}),
      ],
      wires: [wire('commented', 'three'), wire('commented', 'nine')],
    });

    await runner.fire('t1', 'comment_added', {item: item(1, 'doing')});

    expect([1, 2, 3].map(n => itemNow(n).columnId)).toEqual([
      'doing',
      'todo',
      'review',
    ]);
  });

  it('asks the Before item moved chains first, and logs and stops at a refusal', async () => {
    const {runner, itemNow, logged, sentTexts} = setup({
      items: [item(1, 'doing')],
      nodes: [
        node('before', 'before_item_moved'),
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

    expect(await runner.moveItem(item(1, 'doing'), 'done', 'workflow')).toEqual(
      {
        moved: false,
        columnId: 'doing',
        refusal: 'Tests first.',
      },
    );
    expect(itemNow(1).columnId).toBe('doing');
    expect(logged).toEqual([
      [
        'story-w1',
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

    expect(
      await runner.moveItem(item(1, 'doing'), 'review', 'workflow'),
    ).toEqual({moved: true, columnId: 'review', refusal: null});
    expect(sentTexts()).toEqual([
      'Moved from In progress to Review by workflow',
    ]);
  });

  it('refuses for the workflow when the Refuse gives no reason', async () => {
    const {runner} = setup({
      nodes: [node('before', 'before_item_moved'), node('no', 'refuse')],
      wires: [wire('before', 'no')],
    });

    expect(
      (await runner.moveItem(item(1, 'doing'), 'done', 'person')).refusal,
    ).toBe('The workflow refused it.');
  });

  it('does nothing for a move into the column the work item is in', async () => {
    const {runner, logged, workItemRepository} = setup({
      nodes: [node('before', 'before_item_moved'), node('no', 'refuse')],
      wires: [wire('before', 'no')],
    });

    expect(await runner.moveItem(item(1, 'doing'), 'doing', 'person')).toEqual({
      moved: false,
      columnId: 'doing',
      refusal: null,
    });
    expect(logged).toEqual([]);
    expect(workItemRepository.updateWorkItem).not.toHaveBeenCalled();
  });
});

describe('checks', () => {
  /**
   * Before item moved refuses Done; it also has a Send and a Move wired to
   * it, which must never run.
   */
  const world: World = {
    items: [item(1, 'doing')],
    nodes: [
      node('before', 'before_item_moved'),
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
    const {runner, logged, workItemRepository, agentSessionService} =
      setup(world);

    expect(await runner.checkMove(item(1, 'doing'), 'done', 'person')).toBe(
      'Not yet.',
    );
    expect(await runner.checkMove(item(1, 'doing'), 'todo', 'person')).toBe(
      null,
    );
    expect(logged).toEqual([]);
    expect(workItemRepository.updateWorkItem).not.toHaveBeenCalled();
    expect(agentSessionService.send).not.toHaveBeenCalled();
  });

  it("say which of the board's columns would refuse the work item, none for its own", async () => {
    const {runner} = setup({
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

    expect(await runner.refusals(item(1, 'doing'), 'person')).toEqual({
      todo: null,
      doing: null,
      review: null,
      done: 'Not yet.',
    });
  });

  it('never run a Send or a Move after Before item moved, even for a real move', async () => {
    const {runner, itemNow, agentSessionService} = setup(world);

    await runner.moveItem(item(1, 'doing'), 'todo', 'person');

    expect(itemNow(1).columnId).toBe('todo');
    expect(agentSessionService.send).not.toHaveBeenCalled();
  });
});

describe('turns', () => {
  /** Reviewer hears how Build's turns end. */
  const world = (changes: World = {}): World => ({
    items: [item(1, 'doing', {outcome: 'Saved it.'})],
    sessions: [session('s-build', 'build', 'w1')],
    nodes: [
      node('finished', 'session_finished'),
      send('done', 'Finished: {reply} | {note} | {agent}', 'reviewer'),
      node('stuck', 'session_stuck'),
      send('help', 'Stuck: {reason} | {agent}', 'reviewer'),
    ],
    wires: [wire('finished', 'done'), wire('stuck', 'help')],
    ...changes,
  });
  const builds = record('s-build', 'build', 'w1');
  const ended = (
    stopReason: TurnEnd['stopReason'],
    failure: TurnEnd['failure'] = null,
  ): TurnEnd => ({stopReason, failure});

  it('a turn that ends with nothing waiting on the person sets off On session finished, with its last message as the reply', async () => {
    const {runner, endTurn, agentSessionService, sessionService} = setup(
      world({
        events: [
          event('s-build', 1, 'message', {text: 'Working on it.'}, 'w1'),
          event('s-build', 2, 'message', {text: 'All done.'}, 'w1'),
          event('s-build', 3, 'stop', {stopReason: 'end_turn'}, 'w1'),
          event('s-other', 4, 'message', {text: 'Not mine.'}, 'w1'),
        ],
        questions: [
          question(1, 's-other', 'w1'),
          question(2, 's-build', 'w1', true),
        ],
      }),
    );
    runner.listen();

    await endTurn(builds, 'w1', ended('end_turn'));

    expect(sessionService.latestEvent).toHaveBeenCalledWith('s-build', [
      'message',
    ]);
    expect(agentSessionService.send.mock.calls).toEqual([
      [
        task,
        reviewer,
        expect.objectContaining({id: 'w1'}),
        'Finished: All done. | Saved it. | Build',
        {from: 'Workflow', nodeId: 'done'},
        [],
      ],
    ]);
  });

  it('a turn that ends while a question of its session is open sets off nothing', async () => {
    const {runner, endTurn, sentTexts, logged} = setup(
      world({questions: [question(1, 's-build', 'w1')]}),
    );
    runner.listen();

    await endTurn(builds, 'w1', ended('end_turn'));

    expect(sentTexts()).toEqual([]);
    expect(logged).toEqual([]);
  });

  it('a turn that was stopped sets off nothing', async () => {
    const {runner, endTurn, sentTexts, logged} = setup(world());
    runner.listen();

    await endTurn(builds, 'w1', ended('cancelled'));

    expect(sentTexts()).toEqual([]);
    expect(logged).toEqual([]);
  });

  it("a turn that fails or ends short logs that the agent got stuck in the work item's story, and sets off On session stuck", async () => {
    const {runner, endTurn, sentTexts, logged, boardEvents} = setup(world());
    runner.listen();

    await endTurn(
      builds,
      'w1',
      ended(null, {reason: 'agent_exited', message: 'The agent exited.'}),
    );
    await endTurn(builds, 'w1', ended('max_tokens'));
    await endTurn(builds, 'w1', ended('refusal'));
    await endTurn(builds, 'w1', ended('max_turn_requests'));

    const reasons = [
      'The agent exited.',
      'it ran out of room to answer',
      'it refused',
      'its turn ended with "max_turn_requests"',
    ];
    expect(logged).toEqual(
      reasons.flatMap(message => [
        ['story-w1', 'turn_stuck', {agent: 'Build', message}],
        [
          'story-w1',
          'workflow_ran',
          {event: 'session_stuck', nodes: ['stuck', 'help']},
        ],
      ]),
    );
    expect(sentTexts()).toEqual(
      reasons.map(reason => `Stuck: ${reason} | Build`),
    );
    expect(boardEvents.changed).toHaveBeenCalledWith('t1');
  });

  it('a stuck turn for no work item logs nothing, but still sets off On session stuck', async () => {
    const {runner, endTurn, agentSessionService, logged} = setup(world());
    runner.listen();

    await endTurn(record('s-review', 'reviewer', null), null, ended('refusal'));

    expect(logged).toEqual([]);
    expect(agentSessionService.send.mock.calls).toEqual([
      [
        task,
        reviewer,
        null,
        'Stuck: it refused | Reviewer',
        {from: 'Workflow', nodeId: 'help'},
        [],
      ],
    ]);
  });

  it("a turn of a work item's story, or of a project's chat, sets off nothing", async () => {
    const {runner, endTurn, sentTexts, logged} = setup(world());
    runner.listen();

    await endTurn(record('story-w1', null, 'w1'), 'w1', ended('end_turn'));
    await endTurn(record('chat', null, null, null), null, ended('refusal'));

    expect(sentTexts()).toEqual([]);
    expect(logged).toEqual([]);
  });

  it('settles once every turn that ended has been handled, and the session service has told them all', async () => {
    const {runner, turnEnds, worktreeService, sessionService} = setup(world());
    runner.listen();
    let snapshotted = () => {};
    worktreeService.snapshotFor.mockImplementationOnce(
      () =>
        new Promise<void>(resolve => {
          snapshotted = resolve;
        }),
    );
    for (const listener of turnEnds) {
      listener(builds, 'w1', ended('cancelled'));
    }

    let settled = false;
    const settling = runner.settle().then(() => {
      settled = true;
    });
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(settled).toBe(false);
    snapshotted();
    await settling;

    expect(sessionService.told).toHaveBeenCalled();
  });

  it("snapshots the folder each task's turn works in as it starts and ends, and stops listening when told", async () => {
    const {runner, worktreeService, turnStarts, turnEnds, endTurn} =
      setup(world());
    const stop = runner.listen();
    worktreeService.snapshotFor.mockRejectedValueOnce(new Error('git broke'));
    // An agent of the whole task works in the combined folder, even on a
    // turn about one work item.
    const reviews = record('s-review', 'reviewer', null);

    for (const listener of turnStarts) {
      await listener(builds, 'w1');
      await listener(reviews, 'w2');
      await listener(record('chat', null, null, null), null);
    }
    await endTurn(builds, 'w1', ended('cancelled'));
    await endTurn(reviews, 'w2', ended('cancelled'));
    await endTurn(record('chat', null, null, null), null, ended('end_turn'));

    expect(worktreeService.snapshotFor.mock.calls).toEqual([
      ['t1', 'w1', 'start'],
      ['t1', null, 'start'],
      ['t1', 'w1', 'end'],
      ['t1', null, 'end'],
    ]);
    stop();
    expect(turnStarts.size).toBe(0);
    expect(turnEnds.size).toBe(0);
  });
});
