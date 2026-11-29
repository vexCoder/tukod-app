import type {
  ColumnRecord,
  TaskRecord,
  TaskRepository,
  TransitionRecord,
  WorkflowAction,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import {describe, expect, it, vi} from 'vite-plus/test';
import type {SessionService, SessionState} from '../sessions/session.service';
import {WorkItemNotFoundError} from '../tasks/work-item.errors';
import {
  NoBoardError,
  TransitionNotFoundError,
} from '../workflows/workflow.errors';
import type {Workflow, WorkflowService} from '../workflows/workflow.service';
import type {ActionResult, ActionService, CheckRun} from './action.service';
import {
  BlankCommentError,
  FormRequiredError,
  NoMoveThereError,
  NotAWorkItemSessionError,
  NotInColumnError,
  NotManualTransitionError,
} from './board.errors';
import {BoardService} from './board.service';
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
  prompt: '',
  canEdit: false,
  freshSession: false,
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

/** Todo, Doing (an agent's), Review (a fresh agent's) and Done. */
const defaultBoard = (): Pick<Workflow, 'columns' | 'transitions'> => ({
  columns: [
    column('todo', {category: 'unstarted'}),
    column('doing', {kind: 'agent', prompt: 'Build it.', canEdit: true}),
    column('review', {kind: 'agent', prompt: 'Review it.', freshSession: true}),
    column('done', {category: 'done'}),
  ],
  transitions: [
    way('start', 'todo', 'doing'),
    way('finish', 'doing', 'review', {
      trigger: 'agent_finished',
      before: [{type: 'run_check', command: null}],
      after: [{type: 'remove_worktree'}],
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
  ...stamped,
};

const item = (number: number, columnId: string | null): WorkItemRecord => ({
  id: `w${number}`,
  taskId: 't1',
  number,
  title: `W${number}`,
  description: '',
  columnId,
  milestoneId: null,
  goalIds: [],
  questionIds: [],
  tagIds: [],
  approvedAt: null,
  branch: null,
  worktreePath: null,
  outcome: null,
  ...stamped,
});

const check = (exitCode: number): CheckRun => ({
  command: 'vp test',
  folder: '/wt/W1',
  exitCode,
  timedOut: false,
  output: exitCode === 0 ? 'all passed' : '1 failed',
});

const session = (id: string, workItemId: string | null): SessionState => ({
  id,
  projectId: 'p1',
  workItemId,
  agent: 'fake',
  agentSessionId: null,
  status: 'idle',
  queued: [],
  ...stamped,
});

/**
 * Mocks that answer the way the real ones do: task t1 has `items` on `board`,
 * `results` says how each kind of action goes (well, unless it says), and the
 * work items have `sessions`. The locks run work as it comes.
 */
function setup({
  board = defaultBoard(),
  items = [item(1, 'todo')],
  results = {},
  sessions = [],
}: {
  board?: Pick<Workflow, 'columns' | 'transitions'> | null;
  items?: WorkItemRecord[];
  results?: Partial<Record<WorkflowAction['type'], ActionResult>>;
  sessions?: SessionState[];
} = {}) {
  let saved = [...items];
  const made = [...sessions];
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
    updateWorkItem: vi
      .fn<WorkItemRepository['updateWorkItem']>()
      .mockImplementation((id, changes) => {
        saved = saved.map(i => (i.id === id ? {...i, ...changes} : i));
        return Promise.resolve(saved.some(i => i.id === id));
      }),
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
      .mockImplementation((_, workItemId) => {
        const created = session(`s${made.length + 1}`, workItemId);
        made.push(created);
        return Promise.resolve(created);
      }),
    log: vi
      .fn<SessionService['log']>()
      .mockImplementation((sessionId, type, data) => {
        log.push([sessionId, type, data]);
        return Promise.resolve({
          id: `e${log.length}`,
          sessionId,
          seq: log.length,
          createdAt: new Date(0),
          type,
          data,
        });
      }),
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
    workflowService: workflowService as unknown as WorkflowService,
    actionService: actionService as unknown as ActionService,
    sessionService: sessionService as unknown as SessionService,
    locks: locks as unknown as Locks,
  });
  return {
    service,
    actionService,
    sessionService,
    workItemRepository,
    locks,
    log,
    sent,
    columnOf: (number: number) =>
      saved.find(i => i.number === number)?.columnId,
    endTurn: () => endTurn(),
  };
}

/** The types of the actions run, in order. */
const ran = (actionService: ReturnType<typeof setup>['actionService']) =>
  actionService.run.mock.calls.map(([action]) => action.type);

describe('moveWorkItem', () => {
  it("runs the checks and the column's leaving actions, moves, then runs the transition's and the new column's", async () => {
    const board = defaultBoard();
    board.columns[0] = column('todo', {onLeave: [{type: 'remove_worktree'}]});
    board.columns[1] = column('doing', {onEnter: [{type: 'approve'}]});
    board.transitions[0] = way('start', 'todo', 'doing', {
      before: [{type: 'run_check', command: 'a'}],
      after: [{type: 'create_worktree', name: 'b', from: 'dev'}],
    });
    const {service, actionService, workItemRepository, log, locks} = setup({
      board,
    });

    const result = await service.moveWorkItem('t1', 1, 'start');

    expect(result).toEqual({moved: true, columnId: 'doing', failure: null});
    expect(ran(actionService)).toEqual([
      'run_check',
      'remove_worktree',
      'create_worktree',
      'approve',
    ]);
    const order = (n: number) =>
      actionService.run.mock.invocationCallOrder[n] ?? 0;
    const moved = workItemRepository.updateWorkItem.mock.invocationCallOrder[0];
    expect(order(1) < (moved ?? 0) && (moved ?? 0) < order(2)).toBe(true);
    expect(workItemRepository.updateWorkItem).toHaveBeenCalledWith('w1', {
      columnId: 'doing',
    });
    expect(actionService.run).toHaveBeenCalledWith(
      {type: 'remove_worktree'},
      'w1',
    );
    expect(log).toEqual([
      [
        's1',
        'moved',
        {transition: 'Start', from: 'Todo', to: 'Doing', by: 'person'},
      ],
    ]);
    expect(locks.run).toHaveBeenCalledWith('w1', expect.any(Function));
  });

  it('stays when a check fails, says why, and runs nothing after it', async () => {
    const board = defaultBoard();
    board.transitions[0] = way('start', 'todo', 'doing', {
      before: [
        {type: 'run_check', command: 'a'},
        {type: 'create_worktree', name: 'b', from: 'dev'},
      ],
    });
    const failed: ActionResult = {
      ok: false,
      message: '`a` failed, with exit code 1.',
      check: check(1),
    };
    const {service, actionService, workItemRepository, log, sent} = setup({
      board,
      results: {run_check: failed},
    });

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
    expect(log).toEqual([
      ['s1', 'check_ran', check(1)],
      [
        's1',
        'move_refused',
        {
          transition: 'Start',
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
      after: [{type: 'create_worktree', name: 'b', from: 'dev'}],
    });
    const {service, actionService, log, sent, columnOf} = setup({
      board,
      results: {create_worktree: {ok: false, message: 'No repo.'}},
    });

    const result = await service.moveWorkItem('t1', 1, 'start');

    expect(result).toEqual({
      moved: true,
      columnId: 'doing',
      failure: {action: 'create_worktree', message: 'No repo.'},
    });
    expect(columnOf(1)).toBe('doing');
    expect(ran(actionService)).toEqual(['create_worktree']);
    expect(log.at(-1)).toEqual([
      's1',
      'action_failed',
      {transition: 'Start', action: 'create_worktree', message: 'No repo.'},
    ]);
    expect(sent).toEqual([]);
  });

  it("prompts an agent column's agent in the work item's first session, after the prompts sent on the way in", async () => {
    const board = defaultBoard();
    board.columns[1] = column('doing', {
      kind: 'agent',
      prompt: 'Build it.',
      onEnter: [{type: 'send_prompt', text: 'Read the README for {task.key}.'}],
    });
    const {service, sessionService, sent} = setup({
      board,
      sessions: [session('s1', 'w1'), session('s2', 'w1')],
    });

    await service.moveWorkItem('t1', 1, 'start');

    expect(sent).toEqual([
      ['s1', 'Read the README for TUK-12.', {whenBusy: 'queue'}],
      ['s1', 'W1 has come into "Doing".\n\nBuild it.', {whenBusy: 'queue'}],
    ]);
    expect(sessionService.createWorkItemSession).not.toHaveBeenCalled();
  });

  it('gives a column that wants one a fresh session, and makes the first one when there is none', async () => {
    const {service, sessionService, sent, log} = setup({
      items: [item(1, 'review')],
      board: {
        ...defaultBoard(),
        transitions: [
          way('again', 'review', 'doing'),
          way('fresh', 'doing', 'review'),
        ],
      },
    });

    await service.moveWorkItem('t1', 1, 'again');
    await service.moveWorkItem('t1', 1, 'fresh');

    expect(sessionService.createWorkItemSession.mock.calls).toEqual([
      ['p1', 'w1'],
      ['p1', 'w1'],
    ]);
    expect(sent.map(([id, text]) => [id, text])).toEqual([
      ['s1', 'W1 has come into "Doing".\n\nBuild it.'],
      ['s2', 'W1 has come into "Review".\n\nReview it.'],
    ]);
    // The story stays in the first session.
    expect(log.map(([id]) => id)).toEqual(['s1', 's1']);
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
        {whenBusy: 'queue'},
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
    const {service, workItemRepository, log, sessionService} = setup({
      items: [item(1, 'review')],
      sessions: [session('s1', 'w1'), session('s2', 'w1')],
    });

    expect(await service.finishWorkItem('s2', ' Looks right ')).toEqual({
      next: null,
      failure: null,
      checks: [],
    });
    expect(workItemRepository.updateWorkItem).toHaveBeenCalledWith('w1', {
      outcome: 'Looks right',
    });
    expect(log).toEqual([['s2', 'finished', {outcome: 'Looks right'}]]);
    expect(sessionService.afterTurn).not.toHaveBeenCalled();
  });

  it('runs the checks now, and moves once the turn is over, without checking again', async () => {
    const passed: ActionResult = {ok: true, note: null, check: check(0)};
    const {service, actionService, sessionService, columnOf, endTurn, log} =
      setup({
        items: [item(1, 'doing')],
        sessions: [session('s1', 'w1')],
        results: {run_check: passed},
      });

    expect(await service.finishWorkItem('s1', 'Done')).toEqual({
      next: 'Review',
      failure: null,
      checks: [check(0)],
    });
    expect(sessionService.afterTurn).toHaveBeenCalledWith('s1');
    expect(columnOf(1)).toBe('doing');
    endTurn();

    await vi.waitFor(() => expect(columnOf(1)).toBe('review'));
    await vi.waitFor(() =>
      expect(ran(actionService)).toEqual(['run_check', 'remove_worktree']),
    );
    expect(log.map(([, type]) => type)).toEqual([
      'finished',
      'check_ran',
      'moved',
    ]);
    expect(log.at(-1)?.[2]).toEqual({
      transition: 'Finish',
      from: 'Doing',
      to: 'Review',
      by: 'agent',
    });
  });

  it("gives a failing check as the result, and doesn't move", async () => {
    const failed: ActionResult = {
      ok: false,
      message: 'It failed.',
      check: check(1),
    };
    const {service, sessionService, columnOf} = setup({
      items: [item(1, 'doing')],
      sessions: [session('s1', 'w1')],
      results: {run_check: failed},
    });

    expect(await service.finishWorkItem('s1', 'Done')).toEqual({
      next: null,
      failure: {action: 'run_check', message: 'It failed.', check: check(1)},
      checks: [check(1)],
    });
    expect(sessionService.afterTurn).not.toHaveBeenCalled();
    expect(columnOf(1)).toBe('doing');
  });

  it("refuses a session that isn't a work item's", async () => {
    const {service} = setup({sessions: [session('own', null)]});

    await expect(service.finishWorkItem('own', 'x')).rejects.toStrictEqual(
      new NotAWorkItemSessionError('own'),
    );
  });
});

describe('commentOnWorkItem', () => {
  it('sends it to the latest session, stopping the turn it is on', async () => {
    const {service, sent} = setup({
      sessions: [session('s1', 'w1'), session('s2', 'w1')],
    });

    expect((await service.commentOnWorkItem('t1', 1, 'Hold on')).id).toBe('s2');
    expect(sent).toEqual([['s2', 'Hold on', {whenBusy: 'interrupt'}]]);
  });

  it('sends it trimmed, and refuses a blank one', async () => {
    const {service, sent} = setup({sessions: [session('s1', 'w1')]});

    await service.commentOnWorkItem('t1', 1, '  Hold on  ');
    await expect(
      service.commentOnWorkItem('t1', 1, '  '),
    ).rejects.toStrictEqual(new BlankCommentError());

    expect(sent).toEqual([['s1', 'Hold on', {whenBusy: 'interrupt'}]]);
  });

  it('makes the first session when there is none', async () => {
    const {service, sent, sessionService} = setup();

    await service.commentOnWorkItem('t1', 1, 'Hello');

    expect(sessionService.createWorkItemSession).toHaveBeenCalledWith(
      'p1',
      'w1',
    );
    expect(sent).toEqual([['s1', 'Hello', {whenBusy: 'interrupt'}]]);
  });
});
