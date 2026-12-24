import type {
  SessionEventRecord,
  SessionRecord,
  TaskRecord,
  TaskRepository,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import {describe, expect, it, vi} from 'vite-plus/test';
import type {SessionService, SessionState} from '../sessions/session.service';
import {TaskNotFoundError} from '../tasks/task.errors';
import {WorkItemNotFoundError} from '../tasks/work-item.errors';
import type {WorktreeService} from '../tasks/worktree.service';
import {
  NotAnAgentSessionError,
  OtherWorkItemOnError,
  WhichWorkItemError,
  WorkItemOffError,
} from './board.errors';
import type {BoardEvents} from './board-events';
import type {Locks} from './locks';
import {WorkItemTurns} from './work-item-turns';

const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};

const task: TaskRecord = {
  id: 't1',
  projectId: 'p1',
  number: 12,
  title: 'Sessions',
  overview: '',
  scope: [],
  leftOut: '',
  type: 'feat',
  cancelledAt: null,
  worktreePath: '/wt/TUK-12',
  archivedAt: null,
  cleaning: null,
  fromBranch: 'dev',
  columnId: 'doing',
  lastAgentId: null,
  sendCounts: {},
  heldSends: [],
  envId: null,
  envBy: null,
  filePicks: [],
  ...stamped,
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

const session = (
  id: string,
  changes: Partial<SessionRecord>,
): SessionState => ({
  id,
  projectId: 'p1',
  taskId: 't1',
  story: false,
  agentId: null,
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

const sessions = [
  session('build', {agentId: 'build'}),
  session('reviewer', {agentId: 'reviewer'}),
  session('chat', {taskId: null}),
];

/**
 * Mocks that answer the way the real ones do: Build and Reviewer each have a
 * session on task t1, which has these work items; `chat` is a chat's. Work
 * items and the task's story are kept as they change.
 */
function setup({
  items = [item(1), item(2)],
  gone = false,
}: {items?: WorkItemRecord[]; gone?: boolean} = {}) {
  let saved = [...items];
  const story: SessionEventRecord[] = [];
  /** Snapshots and changes of status, in the order they were made. */
  const order: string[] = [];

  const taskRepository = {
    getTask: vi
      .fn<TaskRepository['getTask']>()
      .mockImplementation(async id => (!gone && id === task.id ? task : null)),
  };
  const workItemRepository = {
    listWorkItemsByTask: vi
      .fn<WorkItemRepository['listWorkItemsByTask']>()
      .mockImplementation(async id => saved.filter(i => i.taskId === id)),
    getWorkItemByNumber: vi
      .fn<WorkItemRepository['getWorkItemByNumber']>()
      .mockImplementation(
        async (id, number) =>
          saved.find(i => i.taskId === id && i.number === number) ?? null,
      ),
    updateWorkItem: vi
      .fn<WorkItemRepository['updateWorkItem']>()
      .mockImplementation(async (id, changes) => {
        const found = saved.find(i => i.id === id);
        if (!found) return false;
        saved = saved.map(i => (i.id === id ? {...i, ...changes} : i));
        if (changes.status) order.push(`W${found.number} ${changes.status}`);
        return true;
      }),
  };
  const sessionService = {
    getSession: vi
      .fn<SessionService['getSession']>()
      .mockImplementation(
        async id => sessions.find(s => s.id === id) as SessionState,
      ),
    storyOf: vi
      .fn<SessionService['storyOf']>()
      .mockResolvedValue(session('story', {story: true})),
    latestEvent: vi
      .fn<SessionService['latestEvent']>()
      .mockImplementation(
        async (id, types) =>
          story.findLast(e => e.sessionId === id && types.includes(e.type)) ??
          null,
      ),
    log: vi
      .fn<SessionService['log']>()
      .mockImplementation(async (sessionId, type, data, workItemId) => {
        const seq = story.length + 1;
        const event = {
          id: `e${seq}`,
          sessionId,
          seq,
          createdAt: new Date(0),
          type,
          data,
          workItemId: workItemId ?? null,
        };
        story.push(event);
        return event;
      }),
    listWorkItemEvents: vi
      .fn<SessionService['listWorkItemEvents']>()
      .mockImplementation(async id => story.filter(e => e.workItemId === id)),
    workOn: vi.fn<SessionService['workOn']>(),
  };
  const worktreeService = {
    itemStarted: vi
      .fn<WorktreeService['itemStarted']>()
      .mockImplementation(async ({number}) => {
        order.push(`snapshot before W${number}`);
      }),
    itemStopped: vi
      .fn<WorktreeService['itemStopped']>()
      .mockImplementation(async ({number}) => {
        order.push(`snapshot of W${number}`);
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
  // WorkItemTurns only uses these methods, so only those are mocked.
  const turns = new WorkItemTurns({
    taskRepository: taskRepository as unknown as TaskRepository,
    workItemRepository: workItemRepository as unknown as WorkItemRepository,
    sessionService: sessionService as unknown as SessionService,
    worktreeService: worktreeService as unknown as WorktreeService,
    boardEvents: boardEvents as unknown as BoardEvents,
    locks: locks as unknown as Locks,
  });
  return {
    turns,
    order,
    workItemRepository,
    sessionService,
    worktreeService,
    boardEvents,
    /** What the task's story says, and the work item each is about. */
    logged: () => story.map(e => [e.type, e.data, e.workItemId]),
    itemNow: (number: number) =>
      saved.find(i => i.number === number) as WorkItemRecord,
    statuses: () => saved.map(i => i.status),
    /** Someone asks for a change to a work item. */
    ask: (number: number, request: string) => {
      saved = saved.map(i => (i.number === number ? {...i, request} : i));
    },
  };
}

describe('turning a work item on', () => {
  it('keeps the folder as it was first, then has it on for the session, and says so in the story', async () => {
    const {turns, order, logged, sessionService, boardEvents} = setup({
      items: [item(1), item(2, {request: 'Name it users'})],
    });

    const started = await turns.start('build', 2, 'Build');

    expect(started).toEqual(
      item(2, {status: 'active', request: 'Name it users'}),
    );
    expect(order).toEqual(['snapshot before W2', 'W2 active']);
    expect(logged()).toEqual([
      [
        'item_started',
        {
          number: 2,
          title: 'Item 2',
          agent: 'Build',
          sessionId: 'build',
          request: 'Name it users',
        },
        'w2',
      ],
    ]);
    expect(await turns.on('t1')).toEqual({item: started, sessionId: 'build'});
    // What its turn does from now on is about it.
    expect(sessionService.workOn.mock.calls).toEqual([['build', 'w2']]);
    expect(boardEvents.changed).toHaveBeenCalledWith('t1');
  });

  it('leaves one that is on already on, without another snapshot or entry', async () => {
    const {turns, order, logged, statuses, sessionService} = setup();
    await turns.start('build', 1, 'Build');

    expect(await turns.start('build', 1, 'Build')).toEqual(
      item(1, {status: 'active'}),
    );

    expect(order).toEqual(['snapshot before W1', 'W1 active']);
    expect(logged()).toHaveLength(1);
    expect(statuses()).toEqual(['active', 'todo']);
    expect(sessionService.workOn).toHaveBeenLastCalledWith('build', 'w1');
  });

  it("makes one another session has on this session's, its changes so far kept with it", async () => {
    const {turns, order, logged, sessionService} = setup();
    await turns.start('build', 1, 'Build');

    await turns.start('reviewer', 1, 'Reviewer');

    expect(order).toEqual(['snapshot before W1', 'W1 active']);
    expect(logged().map(([type, data]) => [type, data])).toEqual([
      ['item_started', expect.objectContaining({agent: 'Build'})],
      [
        'item_started',
        expect.objectContaining({agent: 'Reviewer', sessionId: 'reviewer'}),
      ],
    ]);
    expect((await turns.on('t1'))?.sessionId).toBe('reviewer');
    expect(sessionService.workOn).toHaveBeenLastCalledWith('reviewer', 'w1');
  });

  it('is refused while another is on, changing nothing', async () => {
    const {turns, order, logged, statuses, sessionService} = setup();
    await turns.start('build', 1, 'Build');

    for (const sessionId of ['build', 'reviewer']) {
      await expect(turns.start(sessionId, 2, 'Agent')).rejects.toThrow(
        new OtherWorkItemOnError(1),
      );
    }

    expect(statuses()).toEqual(['active', 'todo']);
    expect(order).toEqual(['snapshot before W1', 'W1 active']);
    expect(logged()).toHaveLength(1);
    expect(sessionService.workOn).toHaveBeenCalledOnce();
  });

  it('has only the first on when two are turned on at once', async () => {
    const {turns, statuses} = setup();

    const [first, second] = await Promise.allSettled([
      turns.start('build', 1, 'Build'),
      turns.start('reviewer', 2, 'Reviewer'),
    ]);

    expect(first.status).toBe('fulfilled');
    expect(second).toEqual({
      status: 'rejected',
      reason: new OtherWorkItemOnError(1),
    });
    expect(statuses()).toEqual(['active', 'todo']);
  });

  it('does a done one again', async () => {
    const {turns, order, statuses} = setup({
      items: [item(1, {status: 'done', outcome: 'Did it.'})],
    });

    await turns.start('build', 1, 'Build');

    expect(statuses()).toEqual(['active']);
    expect(order).toEqual(['snapshot before W1', 'W1 active']);
  });

  it("is refused for one the task lacks, for a session that is no agent's, and for a task that is gone", async () => {
    const {turns, statuses} = setup();

    await expect(turns.start('build', 9, 'Build')).rejects.toThrow(
      new WorkItemNotFoundError(9),
    );
    await expect(turns.start('chat', 1, 'Chat')).rejects.toThrow(
      new NotAnAgentSessionError('chat'),
    );
    expect(statuses()).toEqual(['todo', 'todo']);
    await expect(
      setup({gone: true}).turns.start('build', 1, 'Build'),
    ).rejects.toThrow(new TaskNotFoundError('t1'));
  });
});

describe('finishing a work item', () => {
  it('keeps its changes first, then is done with a note, by number or the one that is on', async () => {
    for (const number of [undefined, 1]) {
      const {turns, order, logged, itemNow, ...mocks} = setup();
      const started = await turns.start('build', 1, 'Build');
      mocks.boardEvents.changed.mockClear();

      expect(await turns.finish('build', ' Did it. \n', number)).toEqual({
        item: started,
        asked: null,
      });

      expect(order.slice(2)).toEqual(['snapshot of W1', 'W1 done']);
      expect(itemNow(1)).toEqual(item(1, {status: 'done', outcome: 'Did it.'}));
      expect(logged().at(-1)).toEqual([
        'item_finished',
        {number: 1, title: 'Item 1', outcome: 'Did it.'},
        'w1',
      ]);
      expect(await turns.on('t1')).toBeNull();
      // What its turn does from now on is about none.
      expect(mocks.sessionService.workOn).toHaveBeenLastCalledWith(
        'build',
        null,
      );
      expect(mocks.boardEvents.changed).toHaveBeenCalledWith('t1');
      expect(turns.tookFurther('build')).toBe(true);
    }
  });

  it('is refused when none is on, or the one named is not', async () => {
    const {turns, statuses, order} = setup();

    await expect(turns.finish('build', 'Done')).rejects.toThrow(
      new WhichWorkItemError(),
    );
    await expect(turns.finish('build', 'Done', 2)).rejects.toThrow(
      new WorkItemOffError(2),
    );
    await expect(turns.finish('chat', 'Done')).rejects.toThrow(
      new NotAnAgentSessionError('chat'),
    );
    await turns.start('build', 1, 'Build');
    await expect(turns.finish('build', 'Done', 2)).rejects.toThrow(
      new WorkItemOffError(2),
    );

    expect(statuses()).toEqual(['active', 'todo']);
    expect(order).toEqual(['snapshot before W1', 'W1 active']);
    expect(turns.tookFurther('build')).toBe(false);
  });

  it('is done with the change it was turned on with', async () => {
    const {turns, itemNow} = setup({
      items: [item(1, {request: 'Name it users'})],
    });
    await turns.start('build', 1, 'Build');

    const {asked} = await turns.finish('build', 'Renamed it.');

    expect(asked).toBeNull();
    expect(itemNow(1)).toMatchObject({status: 'done', request: null});
  });

  it('is to do again, saying what was asked, when a change was asked for since it was turned on', async () => {
    for (const before of [null, 'Name it users']) {
      const {turns, ask, order, logged, itemNow, sessionService} = setup({
        items: [item(1, {request: before})],
      });
      await turns.start('build', 1, 'Build');
      ask(1, 'Add an index');

      expect((await turns.finish('build', 'Made it.')).asked).toBe(
        'Add an index',
      );

      expect(order.slice(2)).toEqual(['snapshot of W1', 'W1 todo']);
      expect(itemNow(1)).toMatchObject({
        status: 'todo',
        request: 'Add an index',
        outcome: 'Made it.',
      });
      expect(logged().map(([type]) => type)).toEqual(['item_started']);
      expect(turns.tookFurther('build')).toBe(false);
      expect(sessionService.workOn).toHaveBeenLastCalledWith('build', null);

      // Turned on again, it is done with that too.
      await turns.start('build', 1, 'Build');
      expect((await turns.finish('build', 'Indexed.')).asked).toBeNull();
      expect(itemNow(1)).toMatchObject({status: 'done', request: null});
    }
  });

  it('is done though the folder can not be kept as it is', async () => {
    const {turns, statuses, worktreeService} = setup();
    await turns.start('build', 1, 'Build');
    worktreeService.itemStopped.mockRejectedValueOnce(new Error('git broke'));

    await turns.finish('build', 'Did it.');

    expect(statuses()).toEqual(['done', 'todo']);
  });
});

describe('stopping what is on', () => {
  it('keeps its changes first, then has it to do again, whoever turned it on', async () => {
    const {turns, order, itemNow, boardEvents} = setup({
      items: [item(1, {request: 'Name it users'})],
    });
    const started = await turns.start('build', 1, 'Build');
    boardEvents.changed.mockClear();

    expect(await turns.stop('t1')).toEqual(started);

    expect(order.slice(2)).toEqual(['snapshot of W1', 'W1 todo']);
    expect(itemNow(1)).toEqual(item(1, {request: 'Name it users'}));
    expect(boardEvents.changed).toHaveBeenCalledWith('t1');
    expect(turns.tookFurther('build')).toBe(false);
  });

  it('with a session, stops only what that session turned on', async () => {
    const {turns, statuses, order} = setup();
    await turns.start('build', 1, 'Build');

    expect(await turns.stop('t1', 'reviewer')).toBeNull();
    expect(statuses()).toEqual(['active', 'todo']);
    expect(order).toHaveLength(2);

    expect(await turns.stop('t1', 'build')).toMatchObject({id: 'w1'});
    expect(statuses()).toEqual(['todo', 'todo']);
  });

  it('does nothing when none is on', async () => {
    const {turns, order, workItemRepository, boardEvents} = setup();

    expect(await turns.stop('t1')).toBeNull();
    expect(await turns.stop('t1', 'build')).toBeNull();

    expect(order).toEqual([]);
    expect(workItemRepository.updateWorkItem).not.toHaveBeenCalled();
    expect(boardEvents.changed).not.toHaveBeenCalled();
  });

  it('stops it though the folder can not be kept as it is', async () => {
    const {turns, statuses, worktreeService} = setup();
    await turns.start('build', 1, 'Build');
    worktreeService.itemStopped.mockRejectedValueOnce(new Error('git broke'));

    await turns.stop('t1');

    expect(statuses()).toEqual(['todo', 'todo']);
  });

  it('waits for one being finished, and then has nothing to stop', async () => {
    const {turns, statuses, worktreeService} = setup();
    await turns.start('build', 1, 'Build');
    let stopping: Promise<WorkItemRecord | null> | undefined;
    worktreeService.itemStopped.mockImplementationOnce(async () => {
      stopping = turns.stop('t1');
      // Long enough for it to get ahead, if it didn't wait.
      await new Promise(resolve => setTimeout(resolve, 0));
    });

    await turns.finish('build', 'Did it.');

    expect(await stopping).toBeNull();
    expect(statuses()).toEqual(['done', 'todo']);
  });
});

describe('what is on', () => {
  it('is nothing until one is turned on', async () => {
    expect(await setup().turns.on('t1')).toBeNull();
  });

  it("has no session when the story doesn't say whose it is", async () => {
    const on = item(2, {status: 'active'});

    expect(await setup({items: [item(1), on]}).turns.on('t1')).toEqual({
      item: on,
      sessionId: null,
    });
  });
});

describe('who did a work item', () => {
  it('is the agent that last turned it on', async () => {
    const {turns, itemNow} = setup();
    expect(await turns.doerOf(itemNow(1))).toBeNull();
    await turns.start('build', 1, 'Build');
    await turns.finish('build', 'Done.');
    await turns.start('reviewer', 2, 'Reviewer');
    await turns.finish('reviewer', 'Done.');
    expect(await turns.doerOf(itemNow(1))).toBe('build');

    await turns.start('reviewer', 1, 'Reviewer');

    expect(await turns.doerOf(itemNow(1))).toBe('reviewer');
    expect(await turns.doerOf(itemNow(2))).toBe('reviewer');
  });

  it("is nobody once that agent's session is gone", async () => {
    const {turns, itemNow, sessionService} = setup();
    await turns.start('build', 1, 'Build');
    sessionService.getSession.mockRejectedValue(new Error('Gone.'));

    expect(await turns.doerOf(itemNow(1))).toBeNull();
  });
});

describe('getting work further', () => {
  it('is told once for each session that did', () => {
    const {turns} = setup();
    turns.gotFurther('build');
    turns.gotFurther('build');

    expect(turns.tookFurther('reviewer')).toBe(false);
    expect(turns.tookFurther('build')).toBe(true);
    expect(turns.tookFurther('build')).toBe(false);
  });
});
