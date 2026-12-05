import type {
  ColumnCategory,
  ColumnColor,
  ColumnRecord,
  HeldSend,
  SessionEventRecord,
  TaskRecord,
  TaskRepository,
  TestCaseRecord,
  TestCaseRepository,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import {describe, expect, it, vi} from 'vite-plus/test';
import {SessionNotFoundError} from '../sessions/session.errors';
import type {
  SessionService,
  SessionState,
  StatusListener,
} from '../sessions/session.service';
import {TaskNotFoundError} from '../tasks/task.errors';
import {WorkItemNotFoundError} from '../tasks/work-item.errors';
import type {WorkflowService} from '../workflows/workflow.service';
import type {AgentSessionService} from './agent-session.service';
import type {BoardEvents} from './board-events';
import {
  BlankCommentError,
  NoMoveThereError,
  NotAnAgentSessionError,
  WhichWorkItemError,
} from './board.errors';
import {BoardService, type BoardWorkItem} from './board.service';
import type {GraphRunner, MoveOutcome} from './graph-runner';

const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};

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
  approvedAt: null,
  fromBranch: 'dev',
  ...stamped,
};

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

/** At `minute` past 09:00 on 2 December 2026, UTC. */
const at = (minute: number) => new Date(Date.UTC(2026, 11, 2, 9, minute));

const event = (
  seq: number,
  type: string,
  data: unknown = {},
  workItemId = 'w1',
): SessionEventRecord => ({
  id: `e${seq}`,
  sessionId: `story-${workItemId}`,
  seq,
  createdAt: at(seq),
  type,
  data,
  workItemId,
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

const held: HeldSend = {
  nodeId: 'fix',
  agentId: 'build',
  text: 'Fix what failed.',
  at: '2026-12-02T10:00:00.000Z',
};

/** Lets every promise the mocks started settle. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

/**
 * Mocks that answer the way the real ones do: TUK-12 has `items` on a board
 * of To do, In progress, Review and Done, with `sessions`, `events` and
 * `testCases`. Moving a work item moves it; pressing Start moves those in
 * `startMoves` to In progress, as the workflow would.
 */
function setup({
  items = [item(1, 'todo'), item(2, 'todo')],
  sessions = [],
  events = [],
  testCases = [],
  startMoves = [],
  turnItems = {},
}: {
  items?: WorkItemRecord[];
  sessions?: SessionState[];
  events?: SessionEventRecord[];
  testCases?: TestCaseRecord[];
  startMoves?: number[];
  /** The work item each session's running turn is about, by session id. */
  turnItems?: Record<string, string>;
} = {}) {
  let saved = [...items];
  const logged: Array<[string, string, unknown, string | null | undefined]> =
    [];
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
  const workflowService = {
    listBoardColumns: vi
      .fn<WorkflowService['listBoardColumns']>()
      .mockImplementation(taskId =>
        Promise.resolve(taskId === 't1' ? columns : []),
      ),
  };
  const statusListeners = new Set<StatusListener>();
  const sessionService = {
    currentItem: vi
      .fn<SessionService['currentItem']>()
      .mockImplementation(id => turnItems[id] ?? null),
    listWorkItemSessions: vi
      .fn<SessionService['listWorkItemSessions']>()
      .mockImplementation(id =>
        Promise.resolve(sessions.filter(s => s.workItemId === id)),
      ),
    listWorkItemEvents: vi
      .fn<SessionService['listWorkItemEvents']>()
      .mockImplementation(id =>
        Promise.resolve(events.filter(e => e.workItemId === id)),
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
          id: `logged-${logged.length}`,
          sessionId,
          seq: logged.length,
          createdAt: new Date(0),
          type,
          data,
          workItemId: workItemId ?? null,
        });
      }),
  };
  const agentSessionService = {
    storyOf: vi
      .fn<AgentSessionService['storyOf']>()
      .mockImplementation(of =>
        Promise.resolve(session(`story-${of.id}`, null, of.id)),
      ),
  };
  const graphRunner = {
    personActed: vi
      .fn<GraphRunner['personActed']>()
      .mockResolvedValue(undefined),
    moveItem: vi
      .fn<GraphRunner['moveItem']>()
      .mockImplementation((moving, toColumnId): Promise<MoveOutcome> => {
        saved = saved.map(i =>
          i.id === moving.id ? {...i, columnId: toColumnId} : i,
        );
        return Promise.resolve({
          moved: true,
          columnId: toColumnId,
          refusal: null,
        });
      }),
    refusals: vi.fn<GraphRunner['refusals']>().mockResolvedValue({
      todo: null,
      doing: null,
      review: null,
      done: 'Not yet.',
    }),
    fire: vi
      .fn<GraphRunner['fire']>()
      .mockImplementation((_taskId, type, input) => {
        if (type === 'start' && input.item) {
          const {number} = input.item;
          if (startMoves.includes(number)) {
            saved = saved.map(i =>
              i.number === number ? {...i, columnId: 'doing'} : i,
            );
          }
        }
        return Promise.resolve();
      }),
    keepGoing: vi.fn<GraphRunner['keepGoing']>().mockResolvedValue(undefined),
    stopHere: vi.fn<GraphRunner['stopHere']>().mockResolvedValue(undefined),
  };
  const boardWatchers = new Map<string, Set<() => void>>();
  const boardEvents = {
    changed: vi.fn<BoardEvents['changed']>().mockImplementation(taskId => {
      for (const watcher of Array.from(boardWatchers.get(taskId) ?? [])) {
        watcher();
      }
    }),
    watch: vi
      .fn<BoardEvents['watch']>()
      .mockImplementation((taskId, watcher) => {
        const watchers = boardWatchers.get(taskId) ?? new Set();
        watchers.add(watcher);
        boardWatchers.set(taskId, watchers);
        return () => {
          watchers.delete(watcher);
        };
      }),
  };
  // BoardService only uses these methods, so only those are mocked.
  const service = new BoardService({
    taskRepository: taskRepository as unknown as TaskRepository,
    workItemRepository: workItemRepository as unknown as WorkItemRepository,
    testCaseRepository: testCaseRepository as unknown as TestCaseRepository,
    workflowService: workflowService as unknown as WorkflowService,
    sessionService: sessionService as unknown as SessionService,
    agentSessionService: agentSessionService as unknown as AgentSessionService,
    graphRunner: graphRunner as unknown as GraphRunner,
    boardEvents: boardEvents as unknown as BoardEvents,
  });
  return {
    service,
    workItemRepository,
    sessionService,
    graphRunner,
    boardEvents,
    logged,
    itemNow: (number: number) =>
      saved.find(i => i.number === number) as WorkItemRecord,
    /** Changes a work item as saved, without telling anyone. */
    change: (number: number, changes: Partial<WorkItemRecord>) => {
      saved = saved.map(i => (i.number === number ? {...i, ...changes} : i));
    },
    /** How many watch the board's changes, and sessions' statuses. */
    listening: () => ({
      board: [...boardWatchers.values()].reduce((n, set) => n + set.size, 0),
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

describe('listWorkItems', () => {
  it("lists the task's work items by number, with their named agents' sessions and their test cases' count", async () => {
    const building = session('s-build', 'build', 'w1', {status: 'working'});
    const testing = session('s-test', 'tester', 'w1');
    const sessions = [
      session('story-w1', null, 'w1'),
      // Cleared: no longer the tester's.
      session('s-test-old', 'tester', 'w1', {clearedAt: new Date(0)}),
      building,
      testing,
      session('s-other', 'build', 'w3'),
    ];
    const {service} = setup({
      items: [item(2, 'todo'), item(1, 'doing')],
      sessions,
      testCases: [
        testCase('w1', 1, 'passed'),
        testCase('w1', 2, 'failed'),
        testCase('w1', 3, 'passed'),
      ],
    });

    expect(await service.listWorkItems('t1')).toEqual([
      {
        ...item(1, 'doing'),
        sessions: [building, testing],
        failure: null,
        tests: {passed: 2, total: 3},
        held: null,
      },
      {
        ...item(2, 'todo'),
        sessions: [],
        failure: null,
        tests: {passed: 0, total: 0},
        held: null,
      },
    ] satisfies BoardWorkItem[]);
  });

  it('refuses a task that does not exist', async () => {
    const {service} = setup();

    await expect(service.listWorkItems('nope')).rejects.toStrictEqual(
      new TaskNotFoundError('nope'),
    );
  });

  describe('what last went wrong', () => {
    const failureWith = async (
      events: SessionEventRecord[],
      changes: Partial<WorkItemRecord> = {},
    ) => {
      const {service} = setup({items: [item(1, 'doing', changes)], events});
      const [first] = await service.listWorkItems('t1');
      return first?.failure;
    };

    it('is the latest move refused, agent stuck or loop stopped', async () => {
      expect(
        await failureWith([
          event(1, 'moved', {from: 'To do', to: 'In progress'}),
          event(2, 'turn_stuck', {agent: 'Build', message: 'it refused'}),
          event(3, 'move_refused', {to: 'Done', message: 'Tests first.'}),
          event(4, 'comment', {text: 'Hm'}),
          event(5, 'message', {text: 'Sorry'}),
        ]),
      ).toEqual({message: 'Move to Done refused: Tests first.', at: at(3)});
      expect(
        await failureWith([
          event(1, 'move_refused', {to: 'Done', message: 'Tests first.'}),
          event(2, 'turn_stuck', {agent: 'Build', message: 'it refused'}),
        ]),
      ).toEqual({message: 'it refused', at: at(2)});
      expect(
        await failureWith([
          event(1, 'loop_stopped', {agent: 'Build', rounds: 5}),
        ]),
      ).toEqual({message: 'The workflow stopped a loop.', at: at(1)});
    });

    it('is cleared by a move or a prompt after it', async () => {
      expect(
        await failureWith([
          event(1, 'turn_stuck', {agent: 'Build', message: 'it refused'}),
          event(2, 'moved', {from: 'In progress', to: 'Review'}),
        ]),
      ).toBeNull();
      expect(
        await failureWith([
          event(1, 'move_refused', {to: 'Done', message: 'Tests first.'}),
          event(2, 'prompt', {text: 'Try again.'}),
        ]),
      ).toBeNull();
      expect(
        await failureWith([
          event(1, 'turn_stuck', {message: 'Elsewhere'}, 'w2'),
        ]),
      ).toBeNull();
    });

    it('is a send a stopped loop holds back, asking whether to keep going', async () => {
      const {service} = setup({
        items: [item(1, 'doing', {heldSend: held})],
        events: [event(1, 'moved', {from: 'To do', to: 'In progress'})],
      });

      const [first] = await service.listWorkItems('t1');

      expect(first?.failure).toEqual({
        message: 'The workflow stopped a loop. Keep going?',
        at: new Date('2026-12-02T10:00:00.000Z'),
      });
      expect(first?.held).toEqual(held);
    });
  });
});

describe('watchBoard', () => {
  it("tells the watcher the work items now, and again when the board or one of the task's sessions changes, reading changes close together once", async () => {
    const {service, boardEvents, change, statusChanged, listening} = setup({
      sessions: [
        session('s-build', 'build', 'w1'),
        session('s-elsewhere', 'build', 'w9', {taskId: 't2'}),
      ],
    });
    const watcher = vi.fn<(items: BoardWorkItem[]) => void>();

    const stop = service.watchBoard('t1', watcher);
    await settle();
    expect(watcher).toHaveBeenCalledTimes(1);
    expect(watcher.mock.calls[0]?.[0].map(i => i.number)).toEqual([1, 2]);

    change(1, {columnId: 'review'});
    boardEvents.changed('t1');
    boardEvents.changed('t1');
    await settle();
    expect(watcher).toHaveBeenCalledTimes(2);
    expect(watcher.mock.calls[1]?.[0][0]?.columnId).toBe('review');

    boardEvents.changed('t2');
    statusChanged('s-elsewhere');
    await settle();
    expect(watcher).toHaveBeenCalledTimes(2);

    statusChanged('s-build');
    await settle();
    expect(watcher).toHaveBeenCalledTimes(3);

    expect(listening()).toEqual({board: 1, status: 1});
    stop();
    expect(listening()).toEqual({board: 0, status: 0});
    boardEvents.changed('t1');
    statusChanged('s-build');
    await settle();
    expect(watcher).toHaveBeenCalledTimes(3);
  });
});

describe('moveWorkItem', () => {
  it("moves a work item to a column by its name, whatever its case, or its id, for the person, starting the loops' counts again first", async () => {
    const {service, graphRunner} = setup();

    expect(await service.moveWorkItem('t1', 1, ' REVIEW ')).toEqual({
      moved: true,
      columnId: 'review',
      refusal: null,
    });
    await service.moveWorkItem('t1', 2, 'doing');

    expect(graphRunner.personActed.mock.calls).toEqual([['w1'], ['w2']]);
    expect(graphRunner.moveItem.mock.calls).toEqual([
      [item(1, 'todo'), 'review', 'person'],
      [item(2, 'todo'), 'doing', 'person'],
    ]);
    expect(graphRunner.personActed.mock.invocationCallOrder[0]).toBeLessThan(
      graphRunner.moveItem.mock.invocationCallOrder[0] as number,
    );
  });

  it('says how the move went, refused or not', async () => {
    const {service, graphRunner} = setup();
    const refused: MoveOutcome = {
      moved: false,
      columnId: 'todo',
      refusal: 'Not yet.',
    };
    graphRunner.moveItem.mockResolvedValueOnce(refused);

    expect(await service.moveWorkItem('t1', 1, 'Done')).toEqual(refused);
  });

  it("moves for an agent without starting the loops' counts again", async () => {
    const {service, graphRunner} = setup();

    await service.moveWorkItem('t1', 1, 'Review', 'agent');

    expect(graphRunner.personActed).not.toHaveBeenCalled();
    expect(graphRunner.moveItem).toHaveBeenCalledWith(
      item(1, 'todo'),
      'review',
      'agent',
    );
  });

  it("refuses a column the board doesn't have, naming those it does, and a work item the task doesn't have", async () => {
    const {service, graphRunner} = setup();

    await expect(
      service.moveWorkItem('t1', 1, ' Shipped '),
    ).rejects.toStrictEqual(
      new NoMoveThereError(1, 'Shipped', [
        'To do',
        'In progress',
        'Review',
        'Done',
      ]),
    );
    await expect(service.moveWorkItem('t1', 9, 'Done')).rejects.toStrictEqual(
      new WorkItemNotFoundError(9),
    );
    expect(graphRunner.personActed).not.toHaveBeenCalled();
    expect(graphRunner.moveItem).not.toHaveBeenCalled();
  });
});

describe('moveChecks', () => {
  it('says which columns would refuse the work item if the person moved it there', async () => {
    const {service, graphRunner} = setup();

    expect(await service.moveChecks('t1', 2)).toEqual({
      todo: null,
      doing: null,
      review: null,
      done: 'Not yet.',
    });
    expect(graphRunner.refusals).toHaveBeenCalledWith(
      item(2, 'todo'),
      'person',
    );
  });
});

describe('startWorkItems', () => {
  it('runs the Start chains of each work item once, in turn, and says which left their column', async () => {
    const {service, graphRunner} = setup({
      items: [item(1, 'todo'), item(2, 'todo'), item(3, 'todo')],
      startMoves: [1, 3],
    });

    expect(await service.startWorkItems('t1', [1, 2, 1, 3])).toEqual([
      {number: 1, started: true, reason: null},
      {
        number: 2,
        started: false,
        reason: 'Nothing in the workflow moved it.',
      },
      {number: 3, started: true, reason: null},
    ]);
    expect(graphRunner.fire.mock.calls).toEqual([
      ['t1', 'start', {item: item(1, 'todo')}],
      ['t1', 'start', {item: item(2, 'todo')}],
      ['t1', 'start', {item: item(3, 'todo')}],
    ]);
    expect(graphRunner.personActed.mock.calls).toEqual([
      ['w1'],
      ['w2'],
      ['w3'],
    ]);
    const acted = graphRunner.personActed.mock.invocationCallOrder;
    const fired = graphRunner.fire.mock.invocationCallOrder;
    expect(acted.map((order, at) => order < (fired[at] as number))).toEqual([
      true,
      true,
      true,
    ]);
  });

  it("starts none when one of them isn't the task's", async () => {
    const {service, graphRunner} = setup();

    await expect(service.startWorkItems('t1', [1, 9])).rejects.toStrictEqual(
      new WorkItemNotFoundError(9),
    );
    expect(graphRunner.fire).not.toHaveBeenCalled();
  });
});

describe('commentOnWorkItem', () => {
  it("logs the person's comment in the work item's story and runs the On comment added chains with it, starting the loops' counts again first", async () => {
    const {service, graphRunner, boardEvents, logged} = setup();

    await service.commentOnWorkItem('t1', 2, '  Use the keychain.  ');

    expect(logged).toEqual([
      ['story-w2', 'comment', {text: 'Use the keychain.'}, undefined],
    ]);
    expect(boardEvents.changed).toHaveBeenCalledWith('t1');
    expect(graphRunner.fire.mock.calls).toEqual([
      [
        't1',
        'comment_added',
        {
          item: item(2, 'todo'),
          values: {comment: 'Use the keychain.'},
          images: [],
        },
      ],
    ]);
    expect(graphRunner.personActed.mock.calls).toEqual([['w2']]);
    expect(graphRunner.personActed.mock.invocationCallOrder[0]).toBeLessThan(
      graphRunner.fire.mock.invocationCallOrder[0] as number,
    );
  });

  it('takes pictures with the comment, which may be pictures only, and passes them to the chains', async () => {
    const {service, graphRunner, logged} = setup();
    const shot = {mimeType: 'image/png', data: 'iVBORw0KGgo='};

    await service.commentOnWorkItem('t1', 2, ' ', [shot]);

    expect(logged).toEqual([
      ['story-w2', 'comment', {text: '', images: [shot]}, undefined],
    ]);
    expect(graphRunner.fire.mock.calls).toEqual([
      [
        't1',
        'comment_added',
        {item: item(2, 'todo'), values: {comment: ''}, images: [shot]},
      ],
    ]);
  });

  it('refuses a blank comment, and one on a work item the task lacks', async () => {
    const {service, graphRunner, logged} = setup();

    await expect(
      service.commentOnWorkItem('t1', 1, ' \n '),
    ).rejects.toStrictEqual(new BlankCommentError());
    await expect(
      service.commentOnWorkItem('t1', 9, 'Hi'),
    ).rejects.toStrictEqual(new WorkItemNotFoundError(9));
    expect(logged).toEqual([]);
    expect(graphRunner.personActed).not.toHaveBeenCalled();
    expect(graphRunner.fire).not.toHaveBeenCalled();
  });
});

describe('finishWorkItem', () => {
  const sessions = [
    session('s-build', 'build', 'w1'),
    session('s-review', 'reviewer', null),
    session('chat', null, null, {taskId: null}),
  ];

  it("saves the agent's note as its own work item's outcome, and logs it tagged with the work item", async () => {
    const {service, itemNow, logged, boardEvents} = setup({sessions});

    const finished = await service.finishWorkItem(
      's-build',
      '  Saved the token.  ',
    );

    expect(finished.number).toBe(1);
    expect(itemNow(1).outcome).toBe('Saved the token.');
    expect(logged).toEqual([
      ['s-build', 'finished', {outcome: 'Saved the token.'}, 'w1'],
    ]);
    expect(boardEvents.changed).toHaveBeenCalledWith('t1');
  });

  it('finishes the work item it names, for an agent of the whole task', async () => {
    const {service, itemNow, logged} = setup({sessions});

    await service.finishWorkItem('s-review', 'Reviewed.', 2);

    expect(itemNow(2).outcome).toBe('Reviewed.');
    expect(itemNow(1).outcome).toBeNull();
    expect(logged).toEqual([
      ['s-review', 'finished', {outcome: 'Reviewed.'}, 'w2'],
    ]);
  });

  it('finishes the work item its turn is about, for an agent of the whole task that names none', async () => {
    const {service, itemNow, logged, sessionService} = setup({
      sessions,
      turnItems: {'s-review': 'w2'},
    });

    const finished = await service.finishWorkItem('s-review', 'Reviewed.');

    expect(finished.number).toBe(2);
    expect(itemNow(2).outcome).toBe('Reviewed.');
    expect(itemNow(1).outcome).toBeNull();
    expect(logged).toEqual([
      ['s-review', 'finished', {outcome: 'Reviewed.'}, 'w2'],
    ]);
    expect(sessionService.currentItem.mock.calls).toEqual([['s-review']]);
  });

  it("refuses a project's chat, and an agent of the whole task that names no work item while its turn is about none", async () => {
    const {service, workItemRepository, logged} = setup({sessions});

    await expect(service.finishWorkItem('chat', 'Done')).rejects.toStrictEqual(
      new NotAnAgentSessionError('chat'),
    );
    await expect(
      service.finishWorkItem('s-review', 'Done'),
    ).rejects.toStrictEqual(new WhichWorkItemError());
    expect(workItemRepository.updateWorkItem).not.toHaveBeenCalled();
    expect(logged).toEqual([]);
  });
});

describe('keepGoing and stopHere', () => {
  it("tell the workflow about the work item's stopped loop, by its number", async () => {
    const {service, graphRunner} = setup();

    await service.keepGoing('t1', 1);
    await service.stopHere('t1', 2);

    expect(graphRunner.keepGoing.mock.calls).toEqual([['w1']]);
    expect(graphRunner.stopHere.mock.calls).toEqual([['w2']]);
    await expect(service.keepGoing('t1', 9)).rejects.toStrictEqual(
      new WorkItemNotFoundError(9),
    );
    await expect(service.stopHere('t1', 9)).rejects.toStrictEqual(
      new WorkItemNotFoundError(9),
    );
  });
});
