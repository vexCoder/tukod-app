import type {
  ColumnRecord,
  SessionEventRecord,
  TaskRecord,
  TaskRepository,
  TestCaseRecord,
  TestCaseRepository,
  TransitionRecord,
  WorkflowAction,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import {describe, expect, it, vi} from 'vite-plus/test';
import type {
  SessionService,
  SessionState,
  StatusListener,
} from '../sessions/session.service';
import {TaskNotFoundError} from '../tasks/task.errors';
import {WorkItemNotFoundError} from '../tasks/work-item.errors';
import {
  NoBoardError,
  TransitionNotFoundError,
} from '../workflows/workflow.errors';
import type {Workflow, WorkflowService} from '../workflows/workflow.service';
import type {ActionResult, ActionService, CheckRun} from './action.service';
import type {BoardEvents} from './board-events';
import {
  BlankCommentError,
  FormRequiredError,
  NoMoveThereError,
  NotAWorkItemSessionError,
  NotInColumnError,
  NotManualTransitionError,
} from './board.errors';
import {BoardService, type BoardWorkItem} from './board.service';
import type {Locks} from './locks';

const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};

const column = (
  id: string,
  changes: Partial<ColumnRecord> = {},
): ColumnRecord => ({
  id,
  workflowId: 'board',
  name: id[0]?.toUpperCase() + id.slice(1),
  position: 1,
  x: 0,
  y: 0,
  kind: 'manual',
  category: 'started',
  color: 'gray',
  prompt: '',
  canEdit: false,
  session: 'item',
  onEnter: [],
  onLeave: [],
  ...stamped,
  ...changes,
});

const way = (
  id: string,
  fromColumnId: string,
  toColumnId: string,
  changes: Partial<TransitionRecord> = {},
): TransitionRecord => ({
  id,
  workflowId: 'board',
  fromColumnId,
  toColumnId,
  name: id[0]?.toUpperCase() + id.slice(1),
  trigger: 'manual',
  prompt: '',
  formLabel: null,
  before: [],
  after: [],
  ...stamped,
  ...changes,
});

/**
 * Todo, Doing (an agent's, in the work item's own session), Review (an
 * agent's, in a session the column keeps) and Done, each its own colour.
 */
const defaultBoard = (): Pick<Workflow, 'columns' | 'transitions'> => ({
  columns: [
    column('todo', {category: 'unstarted'}),
    column('doing', {
      kind: 'agent',
      prompt: 'Build it.',
      canEdit: true,
      color: 'amber',
    }),
    column('review', {
      kind: 'agent',
      prompt: 'Review it.',
      session: 'column',
      color: 'purple',
    }),
    column('done', {category: 'done', color: 'green'}),
  ],
  transitions: [
    way('start', 'todo', 'doing'),
    way('finish', 'doing', 'review', {
      trigger: 'agent_finished',
      before: [{type: 'run_check', command: null}],
      after: [{type: 'approve'}],
    }),
    way('approve', 'review', 'done'),
    way('back', 'review', 'doing', {
      prompt: 'Fix what the review found.',
      formLabel: 'What to fix',
    }),
  ],
});

const task: TaskRecord = {
  id: 't1',
  projectId: 'p1',
  number: 12,
  title: 'Sessions',
  goal: '',
  scope: '',
  type: 'feat',
  cancelledAt: null,
  worktreePath: '/wt/TUK-12',
  ...stamped,
};

const item = (
  number: number,
  columnId: string | null,
  changes: Partial<WorkItemRecord> = {},
): WorkItemRecord => ({
  id: `w${number}`,
  taskId: 't1',
  number,
  title: `W${number}`,
  description: '',
  columnId,
  milestoneId: null,
  goalIds: [],
  tagIds: [],
  approvedAt: null,
  outcome: null,
  pendingTransitionId: null,
  ...stamped,
  ...changes,
});

const check = (exitCode: number): CheckRun => ({
  command: 'vp test',
  folder: '/wt/TUK-12',
  exitCode,
  timedOut: false,
  output: exitCode === 0 ? 'all passed' : '1 failed',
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

const event = (
  sessionId: string,
  seq: number,
  type: string,
  data: unknown = {},
): SessionEventRecord => ({
  id: `${sessionId}-e${seq}`,
  sessionId,
  seq,
  createdAt: new Date(seq * 60_000),
  type,
  data,
});

const session = (
  id: string,
  workItemId: string | null,
  columnId: string | null = null,
  changes: Partial<SessionState> = {},
): SessionState => ({
  id,
  projectId: 'p1',
  workItemId,
  columnId,
  agent: 'fake',
  agentSessionId: null,
  status: 'idle',
  queued: [],
  ...stamped,
  ...changes,
});

/**
 * Mocks that answer the way the real ones do: task t1 has `items` on `board`,
 * `results` says how each kind of action goes (well, unless it says), the
 * work items have `sessions` and `testCases`, and the sessions' logs start
 * with `events`. The locks run work as it comes. Board events and status
 * changes reach whoever watches, the way the real ones do.
 */
function setup({
  board = defaultBoard(),
  items = [item(1, 'todo')],
  results = {},
  sessions = [],
  testCases = [],
  events = [],
}: {
  board?: Pick<Workflow, 'columns' | 'transitions'> | null;
  items?: WorkItemRecord[];
  results?: Partial<Record<WorkflowAction['type'], ActionResult>>;
  sessions?: SessionState[];
  testCases?: TestCaseRecord[];
  events?: SessionEventRecord[];
} = {}) {
  let saved = [...items];
  const made = [...sessions];
  const logged = [...events];
  const log: Array<[string, string, unknown]> = [];
  const sent: Array<[string, string, unknown]> = [];
  const taskRepository = {
    getTask: vi
      .fn<TaskRepository['getTask']>()
      .mockImplementation(id => Promise.resolve(id === 't1' ? task : null)),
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
        Promise.resolve(saved.filter(i => i.taskId === taskId)),
      ),
    listWorkItemsWithPendingMoves: vi
      .fn<WorkItemRepository['listWorkItemsWithPendingMoves']>()
      .mockImplementation(() =>
        Promise.resolve(saved.filter(i => i.pendingTransitionId !== null)),
      ),
    updateWorkItem: vi
      .fn<WorkItemRepository['updateWorkItem']>()
      .mockImplementation((id, changes) => {
        saved = saved.map(i => (i.id === id ? {...i, ...changes} : i));
        return Promise.resolve(saved.some(i => i.id === id));
      }),
  };
  const testCaseRepository = {
    listTestCasesByWorkItem: vi
      .fn<TestCaseRepository['listTestCasesByWorkItem']>()
      .mockImplementation(workItemId =>
        Promise.resolve(testCases.filter(t => t.workItemId === workItemId)),
      ),
  };
  const workflowService = {
    getBoard: vi.fn<WorkflowService['getBoard']>().mockImplementation(taskId =>
      Promise.resolve(
        taskId === 't1' && board
          ? {
              workflow: {id: 'board', name: 'Board', taskId, ...stamped},
              ...board,
            }
          : null,
      ),
    ),
    listBoardColumns: vi
      .fn<WorkflowService['listBoardColumns']>()
      .mockImplementation(taskId =>
        Promise.resolve(taskId === 't1' && board ? board.columns : []),
      ),
  };
  const actionService = {
    run: vi
      .fn<ActionService['run']>()
      .mockImplementation(action =>
        Promise.resolve(results[action.type] ?? {ok: true, note: null}),
      ),
    // Like the real one, for the one fill-in these tests use.
    fillIn: vi
      .fn<ActionService['fillIn']>()
      .mockImplementation(text =>
        text.includes('{nope}')
          ? Promise.reject(new Error("{nope} isn't a fill-in."))
          : Promise.resolve(text.replaceAll('{task.key}', 'TUK-12')),
      ),
  };
  let endTurn!: () => void;
  const statusListeners = new Set<StatusListener>();
  const sessionService = {
    getSession: vi.fn<SessionService['getSession']>().mockImplementation(id => {
      const found = made.find(s => s.id === id);
      return found ? Promise.resolve(found) : Promise.reject(new Error(id));
    }),
    listWorkItemSessions: vi
      .fn<SessionService['listWorkItemSessions']>()
      .mockImplementation(id =>
        Promise.resolve(made.filter(s => s.workItemId === id)),
      ),
    createWorkItemSession: vi
      .fn<SessionService['createWorkItemSession']>()
      .mockImplementation((_, workItemId, columnId = null) => {
        const created = session(`s${made.length + 1}`, workItemId, columnId);
        made.push(created);
        return Promise.resolve(created);
      }),
    log: vi
      .fn<SessionService['log']>()
      .mockImplementation((sessionId, type, data) => {
        log.push([sessionId, type, data]);
        const record = event(
          sessionId,
          logged.filter(e => e.sessionId === sessionId).length + 1,
          type,
          data,
        );
        logged.push(record);
        return Promise.resolve(record);
      }),
    // Like the real one: the last of those types in the session's log.
    latestEvent: vi
      .fn<SessionService['latestEvent']>()
      .mockImplementation((sessionId, types) =>
        Promise.resolve(
          logged
            .filter(e => e.sessionId === sessionId && types.includes(e.type))
            .at(-1) ?? null,
        ),
      ),
    send: vi
      .fn<SessionService['send']>()
      .mockImplementation((sessionId, text, options) => {
        sent.push([sessionId, text, options]);
        return Promise.resolve('end_turn');
      }),
    // The turn ends when the test says.
    afterTurn: vi.fn<SessionService['afterTurn']>().mockImplementation(
      () =>
        new Promise(resolve => {
          endTurn = resolve;
        }),
    ),
    onStatus: vi
      .fn<SessionService['onStatus']>()
      .mockImplementation(listener => {
        statusListeners.add(listener);
        return () => statusListeners.delete(listener);
      }),
  };
  const boardWatchers = new Map<string, Set<() => void>>();
  const boardEvents = {
    changed: vi.fn<BoardEvents['changed']>().mockImplementation(taskId => {
      for (const watcher of boardWatchers.get(taskId) ?? []) watcher();
    }),
    watch: vi.fn<BoardEvents['watch']>().mockImplementation((taskId, w) => {
      const watchers = boardWatchers.get(taskId) ?? new Set();
      watchers.add(w);
      boardWatchers.set(taskId, watchers);
      return () => watchers.delete(w);
    }),
  };
  const locks = {
    run: vi
      .fn<(key: string, work: () => Promise<unknown>) => Promise<unknown>>()
      .mockImplementation((_, work) => work()),
  };
  // BoardService only uses these methods, so only those are mocked.
  const service = new BoardService({
    taskRepository: taskRepository as unknown as TaskRepository,
    workItemRepository: workItemRepository as unknown as WorkItemRepository,
    testCaseRepository: testCaseRepository as unknown as TestCaseRepository,
    workflowService: workflowService as unknown as WorkflowService,
    actionService: actionService as unknown as ActionService,
    sessionService: sessionService as unknown as SessionService,
    locks: locks as unknown as Locks,
    boardEvents: boardEvents as unknown as BoardEvents,
  });
  return {
    service,
    actionService,
    sessionService,
    workItemRepository,
    boardEvents,
    locks,
    log,
    sent,
    saved: (number: number) => saved.find(i => i.number === number),
    columnOf: (number: number) =>
      saved.find(i => i.number === number)?.columnId,
    endTurn: () => endTurn(),
    /** A session's status changes, the way a live session tells it. */
    statusChanged: (sessionId: string) => {
      for (const listener of statusListeners) {
        listener(sessionId, {status: 'working', queued: []});
      }
    },
    statusListeners,
    boardWatchers,
  };
}

/** The types of the actions run, in order. */
const ran = (actionService: ReturnType<typeof setup>['actionService']) =>
  actionService.run.mock.calls.map(([action]) => action.type);

describe('moveWorkItem', () => {
  it("runs the checks and the column's leaving actions, moves, then runs the transition's and the new column's", async () => {
    const board = defaultBoard();
    board.columns[0] = column('todo', {
      onLeave: [{type: 'test_cases_passed'}],
      color: 'blue',
    });
    board.columns[1] = column('doing', {
      onEnter: [{type: 'approve'}],
      color: 'amber',
    });
    board.transitions[0] = way('start', 'todo', 'doing', {
      before: [{type: 'run_check', command: 'a'}],
      after: [{type: 'questions_answered'}],
    });
    const {
      service,
      actionService,
      workItemRepository,
      boardEvents,
      log,
      locks,
    } = setup({board});

    const result = await service.moveWorkItem('t1', 1, 'start');

    expect(result).toEqual({moved: true, columnId: 'doing', failure: null});
    expect(ran(actionService)).toEqual([
      'run_check',
      'test_cases_passed',
      'questions_answered',
      'approve',
    ]);
    const order = (n: number) =>
      actionService.run.mock.invocationCallOrder[n] ?? 0;
    const moved = workItemRepository.updateWorkItem.mock.invocationCallOrder[0];
    expect(order(1) < (moved ?? 0) && (moved ?? 0) < order(2)).toBe(true);
    expect(workItemRepository.updateWorkItem).toHaveBeenCalledWith('w1', {
      columnId: 'doing',
      pendingTransitionId: null,
    });
    expect(actionService.run).toHaveBeenCalledWith(
      {type: 'test_cases_passed'},
      'w1',
    );
    expect(log).toEqual([
      [
        's1',
        'moved',
        {
          transition: 'Start',
          from: 'Todo',
          to: 'Doing',
          colors: {from: 'blue', to: 'amber'},
          by: 'person',
        },
      ],
    ]);
    expect(boardEvents.changed).toHaveBeenCalledWith('t1');
    expect(locks.run).toHaveBeenCalledWith('w1', expect.any(Function));
  });

  it('stays when a check fails, says why, and runs nothing after it', async () => {
    const board = defaultBoard();
    board.transitions[0] = way('start', 'todo', 'doing', {
      before: [{type: 'run_check', command: 'a'}, {type: 'approve'}],
    });
    const failed: ActionResult = {
      ok: false,
      message: '`a` failed, with exit code 1.',
      check: check(1),
    };
    const {
      service,
      actionService,
      workItemRepository,
      boardEvents,
      sessionService,
      log,
      sent,
    } = setup({board, results: {run_check: failed}});

    const result = await service.moveWorkItem('t1', 1, 'start');

    expect(result).toEqual({
      moved: false,
      columnId: 'todo',
      failure: {
        action: 'run_check',
        message: '`a` failed, with exit code 1.',
        check: check(1),
      },
    });
    expect(ran(actionService)).toEqual(['run_check']);
    expect(workItemRepository.updateWorkItem).not.toHaveBeenCalled();
    // Nothing moved, but the board shows the refusal.
    expect(boardEvents.changed.mock.calls).toEqual([['t1']]);
    expect(boardEvents.changed.mock.invocationCallOrder[0]).toBeGreaterThan(
      sessionService.log.mock.invocationCallOrder[1] ?? Infinity,
    );
    expect(log).toEqual([
      ['s1', 'check_ran', check(1)],
      [
        's1',
        'move_refused',
        {
          transition: 'Start',
          from: 'Todo',
          to: 'Doing',
          colors: {from: 'gray', to: 'amber'},
          action: 'run_check',
          message: '`a` failed, with exit code 1.',
        },
      ],
    ]);
    expect(sent).toEqual([]);
  });

  it("stops at what fails once it has moved, says so, and doesn't prompt the agent", async () => {
    const board = defaultBoard();
    board.columns[1] = column('doing', {
      kind: 'agent',
      prompt: 'Build it.',
      onEnter: [{type: 'approve'}],
    });
    board.transitions[0] = way('start', 'todo', 'doing', {
      after: [{type: 'questions_answered'}],
    });
    const {service, actionService, boardEvents, log, sent, columnOf} = setup({
      board,
      results: {questions_answered: {ok: false, message: 'Not answered.'}},
    });

    const result = await service.moveWorkItem('t1', 1, 'start');

    expect(result).toEqual({
      moved: true,
      columnId: 'doing',
      failure: {action: 'questions_answered', message: 'Not answered.'},
    });
    expect(columnOf(1)).toBe('doing');
    expect(ran(actionService)).toEqual(['questions_answered']);
    expect(log.at(-1)).toEqual([
      's1',
      'action_failed',
      {
        transition: 'Start',
        action: 'questions_answered',
        message: 'Not answered.',
      },
    ]);
    expect(sent).toEqual([]);
    // Told once for the move, and again for what failed after it.
    expect(boardEvents.changed.mock.calls).toEqual([['t1'], ['t1']]);
  });

  it("prompts the agent of a column that works in the work item's own session there, after the prompts sent on the way in", async () => {
    const board = defaultBoard();
    board.columns[1] = column('doing', {
      kind: 'agent',
      prompt: 'Build it.',
      onEnter: [{type: 'send_prompt', text: 'Read the README for {task.key}.'}],
    });
    const {service, sessionService, sent} = setup({
      board,
      sessions: [session('s1', 'w1', 'review'), session('s2', 'w1')],
    });

    await service.moveWorkItem('t1', 1, 'start');

    const fromDoing = {whenBusy: 'queue', source: {column: 'Doing'}};
    expect(sent).toEqual([
      ['s2', 'Read the README for TUK-12.', fromDoing],
      ['s2', 'W1 has come into "Doing".\n\nBuild it.', fromDoing],
    ]);
    expect(sessionService.createWorkItemSession).not.toHaveBeenCalled();
  });

  it('keeps a session for a column that says so, made the first time the work item comes in, and the work item its own', async () => {
    const {service, sessionService, sent, log} = setup({
      items: [item(1, 'review')],
      board: {
        ...defaultBoard(),
        transitions: [
          way('again', 'review', 'doing'),
          way('back', 'doing', 'review'),
        ],
      },
    });

    for (const move of ['again', 'back', 'again', 'back']) {
      await service.moveWorkItem('t1', 1, move);
    }

    expect(sessionService.createWorkItemSession.mock.calls).toEqual([
      ['p1', 'w1', null],
      ['p1', 'w1', 'review'],
    ]);
    expect(sent.map(([id, text]) => [id, text])).toEqual([
      ['s1', 'W1 has come into "Doing".\n\nBuild it.'],
      ['s2', 'W1 has come into "Review".\n\nReview it.'],
      ['s1', 'W1 has come into "Doing".\n\nBuild it.'],
      ['s2', 'W1 has come into "Review".\n\nReview it.'],
    ]);
    // The story stays in the work item's own session.
    expect(log.map(([id]) => id)).toEqual(['s1', 's1', 's1', 's1']);
  });

  it('gives a column that says so a new session each time the work item comes in', async () => {
    const board = defaultBoard();
    board.columns[2] = column('review', {
      kind: 'agent',
      prompt: 'Review it.',
      session: 'each_time',
    });
    board.transitions = [
      way('again', 'review', 'doing'),
      way('back', 'doing', 'review'),
    ];
    const {service, sessionService, sent} = setup({
      items: [item(1, 'doing')],
      board,
      sessions: [session('s1', 'w1')],
    });

    for (const move of ['back', 'again', 'back']) {
      await service.moveWorkItem('t1', 1, move);
    }

    expect(sessionService.createWorkItemSession.mock.calls).toEqual([
      ['p1', 'w1', 'review'],
      ['p1', 'w1', 'review'],
    ]);
    expect(sent.map(([id]) => id)).toEqual(['s2', 's1', 's3']);
  });

  it("sends a prompt on the way into a column the person works to the work item's own session", async () => {
    const board = defaultBoard();
    board.columns[3] = column('done', {
      category: 'done',
      onEnter: [{type: 'send_prompt', text: 'Approved.'}],
    });
    const {service, sent} = setup({
      board,
      items: [item(1, 'review')],
      sessions: [session('s1', 'w1'), session('s2', 'w1', 'review')],
    });

    await service.moveWorkItem('t1', 1, 'approve');

    expect(sent).toEqual([
      ['s1', 'Approved.', {whenBusy: 'queue', source: {column: 'Done'}}],
    ]);
  });

  it('says which column the board sends each prompt from: the one the work item is in as it goes', async () => {
    const board = defaultBoard();
    board.columns[0] = column('todo', {
      category: 'unstarted',
      onLeave: [{type: 'send_prompt', text: 'Leaving Todo.'}],
    });
    board.columns[1] = column('doing', {
      kind: 'agent',
      prompt: 'Build it.',
      onEnter: [{type: 'send_prompt', text: 'In Doing.'}],
    });
    board.transitions[0] = way('start', 'todo', 'doing', {
      before: [{type: 'send_prompt', text: 'Checking.'}],
    });
    const {service, sent} = setup({board, sessions: [session('s1', 'w1')]});

    await service.moveWorkItem('t1', 1, 'start');

    expect(sent.map(([, text, options]) => [text, options])).toEqual([
      ['Checking.', {whenBusy: 'queue', source: {column: 'Todo'}}],
      ['Leaving Todo.', {whenBusy: 'queue', source: {column: 'Todo'}}],
      ['In Doing.', {whenBusy: 'queue', source: {column: 'Doing'}}],
      [
        'W1 has come into "Doing".\n\nBuild it.',
        {whenBusy: 'queue', source: {column: 'Doing'}},
      ],
    ]);
  });

  it("fails when a prompt's fill-in can't be filled, and sends nothing", async () => {
    const board = defaultBoard();
    board.columns[1] = column('doing', {
      kind: 'agent',
      prompt: 'Build it.',
      onEnter: [{type: 'send_prompt', text: 'On {nope}.'}],
    });
    const {service, sent} = setup({board, sessions: [session('s1', 'w1')]});

    expect(await service.moveWorkItem('t1', 1, 'start')).toEqual({
      moved: true,
      columnId: 'doing',
      failure: {action: 'send_prompt', message: "{nope} isn't a fill-in."},
    });
    expect(sent).toEqual([]);
  });

  it("tells the agent the transition's prompt, and the form with its label", async () => {
    const {service, sent} = setup({
      items: [item(1, 'review')],
      sessions: [session('s1', 'w1')],
    });

    await service.moveWorkItem('t1', 1, 'back', ' Add an index ');

    expect(sent).toEqual([
      [
        's1',
        [
          'W1 has come into "Doing".',
          'Build it.',
          'Fix what the review found.',
          'What to fix: Add an index',
        ].join('\n\n'),
        {whenBusy: 'queue', source: {column: 'Doing'}},
      ],
    ]);
  });

  it("refuses what isn't the person's to take, and moves nothing", async () => {
    const {service, workItemRepository} = setup({items: [item(1, 'review')]});

    await expect(
      service.moveWorkItem('t1', 1, 'back', ' '),
    ).rejects.toStrictEqual(new FormRequiredError('What to fix'));
    await expect(service.moveWorkItem('t1', 1, 'finish')).rejects.toStrictEqual(
      new NotManualTransitionError('Finish'),
    );
    await expect(service.moveWorkItem('t1', 1, 'start')).rejects.toStrictEqual(
      new NotInColumnError(1, 'Start'),
    );
    await expect(service.moveWorkItem('t1', 1, 'nope')).rejects.toStrictEqual(
      new TransitionNotFoundError('nope'),
    );
    await expect(service.moveWorkItem('t1', 2, 'start')).rejects.toStrictEqual(
      new WorkItemNotFoundError(2),
    );
    expect(workItemRepository.updateWorkItem).not.toHaveBeenCalled();
  });

  it('refuses a task with no board', async () => {
    const {service} = setup({board: null});

    await expect(service.moveWorkItem('t1', 1, 'start')).rejects.toStrictEqual(
      new NoBoardError('t1'),
    );
  });

  it('follows auto transitions at once, while their checks allow, ten at most', async () => {
    const looping = {
      columns: [column('x'), column('a'), column('b'), column('c')],
      transitions: [
        way('go', 'x', 'a'),
        way('ab', 'a', 'b', {trigger: 'auto'}),
        way('ba', 'b', 'a', {trigger: 'auto'}),
      ],
    };
    const loop = setup({board: looping, items: [item(1, 'x')]});

    const result = await loop.service.moveWorkItem('t1', 1, 'go');

    const moves = loop.log.filter(([, type]) => type === 'moved');
    expect(moves).toHaveLength(11);
    expect(
      moves
        .slice(1)
        .every(([, , data]) => (data as {by: string}).by === 'auto'),
    ).toBe(true);
    expect(result).toEqual({moved: true, columnId: 'a', failure: null});

    const checked = setup({
      board: {
        columns: looping.columns,
        transitions: [
          way('go', 'x', 'a'),
          way('ab', 'a', 'b', {trigger: 'auto'}),
          way('bc', 'b', 'c', {
            trigger: 'auto',
            before: [{type: 'run_check', command: 'no'}],
          }),
        ],
      },
      items: [item(1, 'x')],
      results: {run_check: {ok: false, message: 'No.'}},
    });
    expect(await checked.service.moveWorkItem('t1', 1, 'go')).toEqual({
      moved: true,
      columnId: 'b',
      failure: null,
    });
  });
});

describe('moveWorkItemTo', () => {
  it("takes the manual transition from the work item's column to the column named, whatever its case", async () => {
    const {service, columnOf, sent} = setup({
      items: [item(1, 'review')],
      sessions: [session('s1', 'w1')],
    });

    expect(await service.moveWorkItemTo('t1', 1, ' done ')).toEqual({
      moved: true,
      columnId: 'done',
      failure: null,
    });
    expect(columnOf(1)).toBe('done');
    expect(sent).toEqual([]);
  });

  it('passes the form on, and still needs it', async () => {
    const {service, sent} = setup({
      items: [item(1, 'review')],
      sessions: [session('s1', 'w1')],
    });

    await expect(
      service.moveWorkItemTo('t1', 1, 'Doing'),
    ).rejects.toStrictEqual(new FormRequiredError('What to fix'));
    await service.moveWorkItemTo('t1', 1, 'Doing', 'Add an index');

    expect(sent.map(([, text]) => text)).toEqual([
      [
        'W1 has come into "Doing".',
        'Build it.',
        'Fix what the review found.',
        'What to fix: Add an index',
      ].join('\n\n'),
    ]);
  });

  it('refuses a column no manual transition leads to, saying where it can go', async () => {
    const {service, workItemRepository} = setup({items: [item(1, 'review')]});

    const refused = service.moveWorkItemTo('t1', 1, 'Todo');

    await expect(refused).rejects.toStrictEqual(
      new NoMoveThereError(1, 'Review', 'Todo', [
        '"Done" (Approve)',
        '"Doing" (Back, needs "What to fix")',
      ]),
    );
    await expect(refused).rejects.toThrowError(
      'W1 can\'t go to "Todo" from "Review". From there it can go to: "Done" (Approve), "Doing" (Back, needs "What to fix").',
    );
    expect(workItemRepository.updateWorkItem).not.toHaveBeenCalled();
  });

  it("doesn't count a transition that isn't the person's", async () => {
    const {service} = setup({items: [item(1, 'doing')]});

    await expect(
      service.moveWorkItemTo('t1', 1, 'Review'),
    ).rejects.toThrowError(
      'W1 can\'t go to "Review" from "Doing": nothing leads out of "Doing" that the person can take.',
    );
  });

  it('refuses a work item in no column, or one the task lacks', async () => {
    const {service} = setup({items: [item(1, null)]});

    await expect(service.moveWorkItemTo('t1', 1, 'Done')).rejects.toThrowError(
      "W1 is in no column, so it can't be moved.",
    );
    await expect(service.moveWorkItemTo('t1', 2, 'Done')).rejects.toStrictEqual(
      new WorkItemNotFoundError(2),
    );
  });
});

describe('startWorkItems', () => {
  it('starts each one along the manual transition that leads to a started column, and leaves the started', async () => {
    const board = defaultBoard();
    board.transitions.unshift(way('skip', 'todo', 'done'));
    const {service, columnOf} = setup({
      board,
      items: [item(1, 'todo'), item(2, 'doing'), item(3, 'todo')],
    });

    expect(await service.startWorkItems('t1', [1, 2, 3, 1])).toEqual([
      {number: 1, started: true, reason: null},
      {number: 2, started: false, reason: 'It is in "Doing" already.'},
      {number: 3, started: true, reason: null},
    ]);
    expect([columnOf(1), columnOf(3)]).toEqual(['doing', 'doing']);
  });

  it("says why it couldn't start one", async () => {
    const board = {
      columns: [
        column('todo', {category: 'unstarted'}),
        column('form', {category: 'unstarted'}),
        column('stuck', {category: 'unstarted'}),
        column('doing'),
      ],
      transitions: [
        way('start', 'todo', 'doing', {
          before: [{type: 'run_check', command: 'a'}],
        }),
        way('ask', 'form', 'doing', {formLabel: 'Why'}),
        way('auto', 'stuck', 'doing', {trigger: 'auto'}),
      ],
    };
    const {service} = setup({
      board,
      items: [
        item(1, 'todo'),
        item(2, 'form'),
        item(3, 'stuck'),
        item(4, null),
      ],
      results: {run_check: {ok: false, message: 'It failed.'}},
    });

    expect(await service.startWorkItems('t1', [1, 2, 3, 4])).toEqual([
      {number: 1, started: false, reason: 'It failed.'},
      {number: 2, started: false, reason: '"Ask" needs "Why" filled in.'},
      {
        number: 3,
        started: false,
        reason: 'No transition the person can take leads out of "Stuck".',
      },
      {number: 4, started: false, reason: 'It is in no column.'},
    ]);
  });

  it('refuses a number the task lacks before starting any', async () => {
    const {service, workItemRepository} = setup();

    await expect(service.startWorkItems('t1', [1, 9])).rejects.toStrictEqual(
      new WorkItemNotFoundError(9),
    );
    expect(workItemRepository.updateWorkItem).not.toHaveBeenCalled();
  });
});

describe('finishWorkItem', () => {
  it('saves the outcome and logs it; with no agent_finished way out, it stays', async () => {
    const {service, workItemRepository, boardEvents, log, sessionService} =
      setup({
        items: [item(1, 'review')],
        sessions: [session('s1', 'w1'), session('s2', 'w1', 'review')],
      });

    expect(await service.finishWorkItem('s2', ' Looks right ')).toEqual({
      next: null,
      failure: null,
      checks: [],
    });
    expect(workItemRepository.updateWorkItem.mock.calls).toEqual([
      ['w1', {outcome: 'Looks right'}],
    ]);
    expect(log).toEqual([['s2', 'finished', {outcome: 'Looks right'}]]);
    expect(boardEvents.changed).toHaveBeenCalledWith('t1');
    expect(sessionService.afterTurn).not.toHaveBeenCalled();
  });

  it('runs the checks now, saves that it waits to move, and moves once the turn is over, without checking again', async () => {
    const passed: ActionResult = {ok: true, note: null, check: check(0)};
    const {service, actionService, sessionService, saved, endTurn, log} = setup(
      {
        items: [item(1, 'doing')],
        sessions: [session('s1', 'w1')],
        results: {run_check: passed},
      },
    );

    expect(await service.finishWorkItem('s1', 'Done')).toEqual({
      next: 'Review',
      failure: null,
      checks: [check(0)],
    });
    expect(sessionService.afterTurn).toHaveBeenCalledWith('s1');
    expect(saved(1)).toMatchObject({
      columnId: 'doing',
      pendingTransitionId: 'finish',
    });
    endTurn();

    await vi.waitFor(() =>
      expect(saved(1)).toMatchObject({
        columnId: 'review',
        pendingTransitionId: null,
      }),
    );
    expect(ran(actionService)).toEqual(['run_check', 'approve']);
    expect(log.map(([, type]) => type)).toEqual([
      'finished',
      'check_ran',
      'moved',
    ]);
    expect(log.at(-1)?.[2]).toEqual({
      transition: 'Finish',
      from: 'Doing',
      to: 'Review',
      colors: {from: 'amber', to: 'purple'},
      by: 'agent',
    });
  });

  it('moves once however often the agent finishes in one turn', async () => {
    const {service, sessionService, log, columnOf, endTurn} = setup({
      items: [item(1, 'doing')],
      sessions: [session('s1', 'w1')],
    });

    await service.finishWorkItem('s1', 'Done');
    expect(await service.finishWorkItem('s1', 'Done, really')).toEqual({
      next: 'Review',
      failure: null,
      checks: [],
    });
    expect(sessionService.afterTurn).toHaveBeenCalledTimes(1);
    endTurn();

    await vi.waitFor(() => expect(columnOf(1)).toBe('review'));
    expect(log.filter(([, type]) => type === 'moved')).toHaveLength(1);
  });

  it("gives a failing check as the result, doesn't move, and drops a move it was waiting to make", async () => {
    const failed: ActionResult = {
      ok: false,
      message: 'It failed.',
      check: check(1),
    };
    const {service, sessionService, saved} = setup({
      items: [item(1, 'doing', {pendingTransitionId: 'finish'})],
      sessions: [session('s1', 'w1')],
      results: {run_check: failed},
    });

    expect(await service.finishWorkItem('s1', 'Done')).toEqual({
      next: null,
      failure: {action: 'run_check', message: 'It failed.', check: check(1)},
      checks: [check(1)],
    });
    expect(sessionService.afterTurn).not.toHaveBeenCalled();
    expect(saved(1)).toMatchObject({
      columnId: 'doing',
      pendingTransitionId: null,
    });
  });

  it("doesn't move it once the turn is over if the person moved it in the meantime", async () => {
    const board = defaultBoard();
    board.transitions.push(way('hold', 'doing', 'todo'));
    const {service, log, saved, endTurn, locks} = setup({
      board,
      items: [item(1, 'doing')],
      sessions: [session('s1', 'w1')],
    });

    await service.finishWorkItem('s1', 'Done');
    await service.moveWorkItem('t1', 1, 'hold');
    expect(saved(1)?.pendingTransitionId).toBeNull();
    endTurn();
    // Finishing, the person's move, then the move that waited.
    await vi.waitFor(() => expect(locks.run).toHaveBeenCalledTimes(3));
    await locks.run.mock.results[2]?.value;

    expect(saved(1)?.columnId).toBe('todo');
    expect(log.map(([, type]) => type)).toEqual(['finished', 'moved']);
  });

  it('stays, and waits no more, when its column refuses to let it go once the turn is over', async () => {
    const board = defaultBoard();
    board.columns[1] = column('doing', {
      kind: 'agent',
      onLeave: [{type: 'questions_answered'}],
    });
    const {service, saved, log, endTurn} = setup({
      board,
      items: [item(1, 'doing')],
      sessions: [session('s1', 'w1')],
      results: {questions_answered: {ok: false, message: 'Q1 is open.'}},
    });

    await service.finishWorkItem('s1', 'Done');
    endTurn();

    await vi.waitFor(() => expect(saved(1)?.pendingTransitionId).toBeNull());
    expect(saved(1)?.columnId).toBe('doing');
    expect(log.at(-1)).toEqual([
      's1',
      'move_refused',
      {
        transition: 'Finish',
        from: 'Doing',
        to: 'Review',
        colors: {from: 'gray', to: 'purple'},
        action: 'questions_answered',
        message: 'Q1 is open.',
      },
    ]);
  });

  it("refuses a session that isn't a work item's", async () => {
    const {service} = setup({sessions: [session('own', null)]});

    await expect(service.finishWorkItem('own', 'x')).rejects.toStrictEqual(
      new NotAWorkItemSessionError('own'),
    );
  });
});

describe('resumePendingMoves', () => {
  it('moves each work item that was waiting to, without checking again, and leaves the rest', async () => {
    const {service, actionService, saved, workItemRepository} = setup({
      items: [
        item(1, 'doing', {pendingTransitionId: 'finish'}),
        item(2, 'doing'),
        item(3, 'doing', {pendingTransitionId: 'finish'}),
      ],
      sessions: [session('s1', 'w1'), session('s3', 'w3')],
    });

    await service.resumePendingMoves();

    expect(workItemRepository.listWorkItemsWithPendingMoves).toHaveBeenCalled();
    for (const number of [1, 3]) {
      expect(saved(number)).toMatchObject({
        columnId: 'review',
        pendingTransitionId: null,
      });
    }
    expect(saved(2)?.columnId).toBe('doing');
    expect(ran(actionService)).toEqual(['approve', 'approve']);
  });

  it('logs a move that went wrong in the story, and waits no more', async () => {
    const {service, saved, log} = setup({
      // Moved since it said it was done, so "Finish" no longer leads out.
      items: [item(1, 'review', {pendingTransitionId: 'finish'})],
      sessions: [session('s1', 'w1')],
    });

    await service.resumePendingMoves();

    expect(saved(1)).toMatchObject({
      columnId: 'review',
      pendingTransitionId: null,
    });
    expect(log).toEqual([
      [
        's1',
        'move_failed',
        {
          transition: 'Finish',
          message: new NotInColumnError(1, 'Finish').message,
        },
      ],
    ]);
  });
});

describe('commentOnWorkItem', () => {
  it('sends it to the session its agent works in now, stopping the turn it is on', async () => {
    const sessions = [session('s1', 'w1'), session('s2', 'w1', 'review')];
    const inReview = setup({items: [item(1, 'review')], sessions});
    const inDoing = setup({items: [item(1, 'doing')], sessions});

    expect(
      (await inReview.service.commentOnWorkItem('t1', 1, 'Hold on')).id,
    ).toBe('s2');
    expect(
      (await inDoing.service.commentOnWorkItem('t1', 1, 'Hold on')).id,
    ).toBe('s1');
    expect(inReview.sent).toEqual([['s2', 'Hold on', {whenBusy: 'interrupt'}]]);
    expect(inDoing.sent).toEqual([['s1', 'Hold on', {whenBusy: 'interrupt'}]]);
  });

  it("sends it to the work item's own session in a column the person works, whatever session the column names", async () => {
    const board = defaultBoard();
    board.columns[3] = column('done', {category: 'done', session: 'column'});
    const {service, sent, sessionService} = setup({
      board,
      items: [item(1, 'done')],
      sessions: [
        session('s1', 'w1', 'review'),
        session('s2', 'w1'),
        session('s3', 'w1', 'done'),
      ],
    });

    await service.commentOnWorkItem('t1', 1, 'Nice');

    expect(sent).toEqual([['s2', 'Nice', {whenBusy: 'interrupt'}]]);
    expect(sessionService.createWorkItemSession).not.toHaveBeenCalled();
  });

  it('sends it trimmed, and refuses a blank one', async () => {
    const {service, sent} = setup({sessions: [session('s1', 'w1')]});

    await service.commentOnWorkItem('t1', 1, '  Hold on  ');
    await expect(
      service.commentOnWorkItem('t1', 1, '  '),
    ).rejects.toStrictEqual(new BlankCommentError());

    expect(sent).toEqual([['s1', 'Hold on', {whenBusy: 'interrupt'}]]);
  });

  it("makes the session the column's agent works in when there is none", async () => {
    const own = setup();
    await own.service.commentOnWorkItem('t1', 1, 'Hello');
    expect(own.sessionService.createWorkItemSession).toHaveBeenCalledWith(
      'p1',
      'w1',
      null,
    );
    expect(own.sent).toEqual([['s1', 'Hello', {whenBusy: 'interrupt'}]]);

    const kept = setup({items: [item(1, 'review')]});
    await kept.service.commentOnWorkItem('t1', 1, 'Hello');
    expect(kept.sessionService.createWorkItemSession).toHaveBeenCalledWith(
      'p1',
      'w1',
      'review',
    );
  });
});

describe('listWorkItems', () => {
  it("gives the task's work items, each with its sessions", async () => {
    const sessions = [
      session('s1', 'w1'),
      session('s2', 'w2'),
      session('s3', 'w1', 'review'),
    ];
    const {service} = setup({
      items: [item(1, 'review'), item(2, 'doing')],
      sessions,
    });

    expect(await service.listWorkItems('t1')).toEqual([
      {
        ...item(1, 'review'),
        sessions: [sessions[0], sessions[2]],
        failure: null,
        tests: {passed: 0, total: 0},
      },
      {
        ...item(2, 'doing'),
        sessions: [sessions[1]],
        failure: null,
        tests: {passed: 0, total: 0},
      },
    ]);
  });

  it("counts each work item's test cases, and those marked passed", async () => {
    const {service} = setup({
      items: [item(1, 'review'), item(2, 'doing')],
      testCases: [
        testCase('w1', 1, 'passed'),
        testCase('w1', 2, 'failed'),
        testCase('w1', 3, 'passed'),
        testCase('w1', 4, 'untested'),
        testCase('w2', 1, 'failed'),
      ],
    });

    expect(
      (await service.listWorkItems('t1')).map(i => [i.number, i.tests]),
    ).toEqual([
      [1, {passed: 2, total: 4}],
      [2, {passed: 0, total: 1}],
    ]);
  });

  it("gives the refusal or failed action its own session's log ends on, until a move after it", async () => {
    const {service, sessionService} = setup({
      items: [
        item(1, 'doing'),
        item(2, 'doing'),
        item(3, 'doing'),
        item(4, 'todo'),
        item(5, 'review'),
      ],
      sessions: [
        session('s1', 'w1'),
        session('s2', 'w2'),
        session('s3', 'w3'),
        session('s5', 'w5', 'review'),
      ],
      events: [
        // Refused, then moved, then an action failed after that move.
        event('s1', 1, 'move_refused', {message: 'T1 is open.'}),
        event('s1', 2, 'moved', {}),
        event('s1', 3, 'action_failed', {message: 'Q1 is open.'}),
        event('s1', 4, 'message', {text: 'On it.'}),
        // Refused, then a move went through.
        event('s2', 1, 'move_refused', {message: 'T1 is open.'}),
        event('s2', 2, 'moved', {}),
        event('s2', 3, 'stop', {}),
        // Refused, and nothing has moved it since.
        event('s3', 1, 'moved', {}),
        event('s3', 2, 'move_refused', {message: 'The check failed.'}),
        // Only a column's session says so: it isn't the story.
        event('s5', 1, 'move_refused', {message: 'Not the story.'}),
      ],
    });

    expect(
      (await service.listWorkItems('t1')).map(i => [i.number, i.failure]),
    ).toEqual([
      [1, {message: 'Q1 is open.', at: new Date(3 * 60_000)}],
      [2, null],
      [3, {message: 'The check failed.', at: new Date(2 * 60_000)}],
      [4, null],
      [5, null],
    ]);
    expect(sessionService.latestEvent.mock.calls).toEqual(
      ['s1', 's2', 's3'].map(id => [
        id,
        ['move_refused', 'action_failed', 'moved'],
      ]),
    );
    expect(sessionService.createWorkItemSession).not.toHaveBeenCalled();
  });

  it('clears a failure once the work item moves on', async () => {
    const board = defaultBoard();
    board.transitions[0] = way('start', 'todo', 'doing', {
      before: [{type: 'questions_answered'}],
    });
    const results: Partial<Record<WorkflowAction['type'], ActionResult>> = {
      questions_answered: {ok: false, message: 'Q1 is open.'},
    };
    const {service} = setup({board, results});

    await service.moveWorkItem('t1', 1, 'start');
    const [refused] = await service.listWorkItems('t1');
    delete results.questions_answered;
    await service.moveWorkItem('t1', 1, 'start');
    const [moved] = await service.listWorkItems('t1');

    expect(refused?.failure).toEqual({
      message: 'Q1 is open.',
      at: new Date(60_000),
    });
    expect(moved?.failure).toBeNull();
  });

  it('refuses a task that is not there', async () => {
    const {service} = setup();

    await expect(service.listWorkItems('nope')).rejects.toStrictEqual(
      new TaskNotFoundError('nope'),
    );
  });
});

describe('watchBoard', () => {
  it("gives the work items now, and again when the board changes or one of the task's agents does", async () => {
    const {service, boardEvents, statusChanged} = setup({
      items: [item(1, 'todo')],
      sessions: [
        session('s1', 'w1'),
        session('chat', null),
        session('other', 'w9'),
      ],
    });
    const heard: BoardWorkItem[][] = [];

    const stop = service.watchBoard('t1', items => heard.push(items));
    await vi.waitFor(() => expect(heard).toHaveLength(1));
    expect(heard[0]?.map(i => i.number)).toEqual([1]);

    boardEvents.changed('t1');
    await vi.waitFor(() => expect(heard).toHaveLength(2));
    statusChanged('s1');
    await vi.waitFor(() => expect(heard).toHaveLength(3));

    // Another task's board, a project's chat, and a session of a work item
    // that is gone tell it nothing.
    boardEvents.changed('t2');
    statusChanged('chat');
    statusChanged('other');
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(heard).toHaveLength(3);
    stop();
    boardEvents.changed('t1');
    statusChanged('s1');
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(heard).toHaveLength(3);
  });

  it('reads changes close together once', async () => {
    const {service, boardEvents, workItemRepository} = setup();
    const heard: BoardWorkItem[][] = [];

    service.watchBoard('t1', items => heard.push(items));
    boardEvents.changed('t1');
    boardEvents.changed('t1');
    boardEvents.changed('t1');
    await vi.waitFor(() => expect(heard.length).toBeGreaterThan(0));
    await new Promise(resolve => setTimeout(resolve, 20));

    expect(heard).toHaveLength(1);
    expect(workItemRepository.listWorkItemsByTask).toHaveBeenCalledTimes(1);
  });

  it('stops listening once stopped', async () => {
    const {service, statusListeners, boardWatchers} = setup();

    const stop = service.watchBoard('t1', () => {});
    expect(statusListeners.size).toBe(1);
    expect(boardWatchers.get('t1')?.size).toBe(1);
    stop();

    expect(statusListeners.size).toBe(0);
    expect(boardWatchers.get('t1')?.size).toBe(0);
  });
});
