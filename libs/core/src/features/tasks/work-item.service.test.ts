import type {
  ColumnCategory,
  ColumnRecord,
  GoalRecord,
  GoalRepository,
  MilestoneRecord,
  MilestoneRepository,
  TagRecord,
  TagRepository,
  TaskRecord,
  TaskRepository,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import type {BoardEvents} from '../boards/board-events';
import type {GraphRunner} from '../boards/graph-runner';
import {TagNotFoundError} from '../projects/tag.errors';
import type {SessionService, SessionState} from '../sessions/session.service';
import type {WorkflowService} from '../workflows/workflow.service';
import {GoalNotFoundError} from './goal.errors';
import {MilestoneNotFoundError} from './milestone.errors';
import {TaskNotFoundError} from './task.errors';
import {
  BlankWorkItemTitleError,
  WorkItemNotFoundError,
} from './work-item.errors';
import {WorkItemService} from './work-item.service';
import type {WorktreeService} from './worktree.service';

const now = new Date(Date.UTC(2026, 10, 28, 12, 0));
const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};

const task: TaskRecord = {
  id: 't1',
  projectId: 'p1',
  number: 1,
  title: 'Sessions',
  goal: '',
  scope: '',
  type: 'feat',
  cancelledAt: null,
  worktreePath: '/wt/TUK-1/combined',
  approvedAt: null,
  fromBranch: 'dev',
  ...stamped,
};

const column = (
  id: string,
  category: ColumnCategory,
  position: number,
): ColumnRecord => ({
  id,
  workflowId: 'board',
  name: id,
  position,
  category,
  color: 'gray',
  ...stamped,
});

/** The first column has started, so the first one that hasn't is second. */
const columns: ColumnRecord[] = [
  column('triage', 'started', 1),
  column('todo', 'unstarted', 2),
  column('doing', 'started', 3),
  column('done', 'done', 4),
];

const milestones: MilestoneRecord[] = [
  {
    id: 'm1',
    taskId: 't1',
    number: 1,
    title: 'Backend',
    description: '',
    ...stamped,
  },
];

const goals: GoalRecord[] = [1, 2].map(number => ({
  id: `g${number}`,
  taskId: 't1',
  number,
  text: `goal ${number}`,
  description: '',
  ...stamped,
}));

const tags: TagRecord[] = [
  {id: 'db', projectId: 'p1', name: 'db', ...stamped},
  {id: 'ui', projectId: 'p1', name: 'ui', ...stamped},
  {id: 'theirs', projectId: 'p2', name: 'db', ...stamped},
];

/** A session of one of t1's named agents, for a work item, busy on a turn. */
const session = (id: string, workItemId: string): SessionState => ({
  id,
  projectId: 'p1',
  taskId: 't1',
  workItemId,
  agentId: 'build',
  agent: 'fake',
  agentSessionId: null,
  clearedAt: null,
  mode: null,
  model: null,
  effort: null,
  autoCompact: null,
  status: 'working',
  queued: [],
  ...stamped,
});

/** Where the worktree service makes a work item's folder. */
const folderOf = (number: number) => `/wt/TUK-1/W${number}`;

/**
 * Mocks that answer the way the real ones do: `t1` is the only task, on a
 * board of `board`, with M1, G1 and G2, and `sessions` are its agents'. The
 * worktree service makes each work item's folder, unless the task has no
 * combined folder, and saves where it is. Board events are only noted, and
 * the graph runner runs no chains.
 */
function setup(
  board: ColumnRecord[] = columns,
  {
    sessions = [],
    combined = true,
  }: {sessions?: SessionState[]; combined?: boolean} = {},
) {
  let items: WorkItemRecord[] = [];
  const byNumber =
    <T extends {taskId: string; number: number}>(list: T[]) =>
    (taskId: string, number: number) =>
      Promise.resolve(
        list.find(x => x.taskId === taskId && x.number === number) ?? null,
      );
  const taskRepository = {
    getTask: vi
      .fn<TaskRepository['getTask']>()
      .mockImplementation(id => Promise.resolve(id === 't1' ? task : null)),
  };
  const workItemRepository = {
    createWorkItem: vi
      .fn<WorkItemRepository['createWorkItem']>()
      .mockImplementation(input => {
        const created: WorkItemRecord = {
          id: `w${items.length + 1}`,
          ...input,
          number: items.length + 1,
          outcome: null,
          worktreePath: null,
          sendCounts: {},
          heldSend: null,
          ...stamped,
        };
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
      .mockImplementation((taskId, number) => byNumber(items)(taskId, number)),
    listWorkItemsByTask: vi
      .fn<WorkItemRepository['listWorkItemsByTask']>()
      .mockImplementation(taskId =>
        Promise.resolve(items.filter(i => i.taskId === taskId)),
      ),
    updateWorkItem: vi
      .fn<WorkItemRepository['updateWorkItem']>()
      .mockImplementation((id, changes) => {
        items = items.map(i => (i.id === id ? {...i, ...changes} : i));
        return Promise.resolve(items.some(i => i.id === id));
      }),
    deleteWorkItem: vi
      .fn<WorkItemRepository['deleteWorkItem']>()
      .mockImplementation(id => {
        items = items.filter(i => i.id !== id);
        return Promise.resolve(true);
      }),
  };
  const workflowService = {
    listBoardColumns: vi
      .fn<WorkflowService['listBoardColumns']>()
      .mockImplementation(taskId =>
        Promise.resolve(taskId === 't1' ? board : []),
      ),
  };
  const milestoneRepository = {
    getMilestoneByNumber: vi
      .fn<MilestoneRepository['getMilestoneByNumber']>()
      .mockImplementation(byNumber(milestones)),
  };
  const goalRepository = {
    getGoalByNumber: vi
      .fn<GoalRepository['getGoalByNumber']>()
      .mockImplementation(byNumber(goals)),
  };
  const tagRepository = {
    getTag: vi
      .fn<TagRepository['getTag']>()
      .mockImplementation(id =>
        Promise.resolve(tags.find(t => t.id === id) ?? null),
      ),
  };
  const boardEvents = {changed: vi.fn<BoardEvents['changed']>()};
  const worktreeService = {
    // Like the real one: the folder is saved on the work item, and none is
    // made for a task without a combined folder.
    makeItemFolder: vi
      .fn<WorktreeService['makeItemFolder']>()
      .mockImplementation(itemId => {
        const made = items.find(i => i.id === itemId);
        if (!combined || !made) return Promise.resolve(null);
        const path = folderOf(made.number);
        items = items.map(i =>
          i.id === itemId ? {...i, worktreePath: path} : i,
        );
        return Promise.resolve(path);
      }),
    removeItemFolder: vi
      .fn<WorktreeService['removeItemFolder']>()
      .mockImplementation(itemId => {
        items = items.map(i =>
          i.id === itemId ? {...i, worktreePath: null} : i,
        );
        return Promise.resolve();
      }),
  };
  const sessionService = {
    listWorkItemSessions: vi
      .fn<SessionService['listWorkItemSessions']>()
      .mockImplementation(workItemId =>
        Promise.resolve(sessions.filter(s => s.workItemId === workItemId)),
      ),
    stop: vi.fn<SessionService['stop']>().mockResolvedValue(),
  };
  const graphRunner = {
    fire: vi.fn<GraphRunner['fire']>().mockResolvedValue(),
  };
  // WorkItemService only uses these methods, so only those are mocked.
  const service = new WorkItemService({
    taskRepository: taskRepository as unknown as TaskRepository,
    workItemRepository: workItemRepository as unknown as WorkItemRepository,
    workflowService: workflowService as unknown as WorkflowService,
    milestoneRepository: milestoneRepository as unknown as MilestoneRepository,
    goalRepository: goalRepository as unknown as GoalRepository,
    tagRepository: tagRepository as unknown as TagRepository,
    boardEvents: boardEvents as unknown as BoardEvents,
    worktreeService: worktreeService as unknown as WorktreeService,
    sessionService: sessionService as unknown as SessionService,
    graphRunner: graphRunner as unknown as GraphRunner,
  });
  return {
    service,
    workItemRepository,
    workflowService,
    boardEvents,
    worktreeService,
    sessionService,
    graphRunner,
    items: () => items,
  };
}

beforeEach(() => {
  vi.useFakeTimers({toFake: ['Date']});
  vi.setSystemTime(now);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('addWorkItem', () => {
  it("adds it in the board's first column that hasn't started, with its links as the task's own ids", async () => {
    const {service, workItemRepository, workflowService} = setup();

    const item = await service.addWorkItem('t1', {
      title: ' Schema ',
      description: ' The tables ',
      milestone: 1,
      goals: [2, 1, 2],
      tagIds: ['ui', 'db', 'ui'],
    });

    expect(workItemRepository.createWorkItem).toHaveBeenCalledWith({
      taskId: 't1',
      title: 'Schema',
      description: 'The tables',
      columnId: 'todo',
      milestoneId: 'm1',
      goalIds: ['g2', 'g1'],
      tagIds: ['ui', 'db'],
    });
    expect(item).toMatchObject({number: 1, columnId: 'todo'});
    expect(workflowService.listBoardColumns).toHaveBeenCalledWith('t1');
  });

  it("puts it in the board's first column when every column has started", async () => {
    const {service, workItemRepository} = setup([
      column('doing', 'started', 1),
      column('done', 'done', 2),
    ]);

    await service.addWorkItem('t1', {title: 'Schema'});

    expect(workItemRepository.createWorkItem).toHaveBeenCalledWith(
      expect.objectContaining({columnId: 'doing'}),
    );
  });

  it('puts it in no column while the board has none', async () => {
    const {service, workItemRepository} = setup([]);

    await service.addWorkItem('t1', {title: 'Schema'});

    expect(workItemRepository.createWorkItem).toHaveBeenCalledWith(
      expect.objectContaining({columnId: null}),
    );
  });

  it('starts with no links when none are given', async () => {
    const {service, workItemRepository} = setup();

    await service.addWorkItem('t1', {title: 'Schema'});

    expect(workItemRepository.createWorkItem).toHaveBeenCalledWith({
      taskId: 't1',
      title: 'Schema',
      description: '',
      columnId: 'todo',
      milestoneId: null,
      goalIds: [],
      tagIds: [],
    });
  });

  it("refuses a blank title, a missing task, or a link that isn't the task's", async () => {
    const {service, workItemRepository} = setup();
    const add = (input: Parameters<WorkItemService['addWorkItem']>[1]) =>
      service.addWorkItem('t1', input);

    await expect(add({title: ' '})).rejects.toStrictEqual(
      new BlankWorkItemTitleError(),
    );
    await expect(
      service.addWorkItem('nope', {title: 'x'}),
    ).rejects.toStrictEqual(new TaskNotFoundError('nope'));
    await expect(add({title: 'x', milestone: 2})).rejects.toStrictEqual(
      new MilestoneNotFoundError(2),
    );
    await expect(add({title: 'x', goals: [1, 3]})).rejects.toStrictEqual(
      new GoalNotFoundError(3),
    );
    await expect(add({title: 'x', tagIds: ['theirs']})).rejects.toStrictEqual(
      new TagNotFoundError('theirs'),
    );
    expect(workItemRepository.createWorkItem).not.toHaveBeenCalled();
  });

  it('makes its own folder once it is saved, and then runs the On item created chains with it', async () => {
    const {service, workItemRepository, worktreeService, graphRunner, items} =
      setup();

    const made = await service.addWorkItem('t1', {title: 'Schema'});

    const expected: WorkItemRecord = {
      id: 'w1',
      taskId: 't1',
      number: 1,
      title: 'Schema',
      description: '',
      columnId: 'todo',
      milestoneId: null,
      goalIds: [],
      tagIds: [],
      outcome: null,
      worktreePath: folderOf(1),
      sendCounts: {},
      heldSend: null,
      ...stamped,
    };
    expect(made).toEqual(expected);
    expect(items()).toEqual([expected]);
    expect(worktreeService.makeItemFolder.mock.calls).toEqual([['w1']]);
    expect(graphRunner.fire.mock.calls).toEqual([
      ['t1', 'item_created', {item: expected}],
    ]);
    const order = (mock: {mock: {invocationCallOrder: number[]}}) =>
      mock.mock.invocationCallOrder[0] ?? Number.NaN;
    expect(order(workItemRepository.createWorkItem)).toBeLessThan(
      order(worktreeService.makeItemFolder),
    );
    expect(order(worktreeService.makeItemFolder)).toBeLessThan(
      order(graphRunner.fire),
    );
  });

  it('has no folder in a task without a combined folder, and still runs the On item created chains', async () => {
    const {service, graphRunner} = setup(columns, {combined: false});

    const made = await service.addWorkItem('t1', {title: 'Schema'});

    expect(made.worktreePath).toBeNull();
    expect(graphRunner.fire.mock.calls).toEqual([
      ['t1', 'item_created', {item: made}],
    ]);
  });

  it('makes no folder and runs no chains for one it refuses', async () => {
    const {service, worktreeService, graphRunner} = setup();

    await expect(service.addWorkItem('t1', {title: ' '})).rejects.toStrictEqual(
      new BlankWorkItemTitleError(),
    );
    await expect(
      service.addWorkItem('t1', {title: 'x', goals: [9]}),
    ).rejects.toStrictEqual(new GoalNotFoundError(9));

    expect(worktreeService.makeItemFolder).not.toHaveBeenCalled();
    expect(graphRunner.fire).not.toHaveBeenCalled();
  });
});

describe('getWorkItem', () => {
  it("gives the task's work item by number, or refuses a number it lacks", async () => {
    const {service, items} = setup();
    await service.addWorkItem('t1', {title: 'Schema'});

    expect(await service.getWorkItem('t1', 1)).toEqual(items()[0]);
    await expect(service.getWorkItem('t1', 2)).rejects.toStrictEqual(
      new WorkItemNotFoundError(2),
    );
    await expect(service.getWorkItem('t2', 1)).rejects.toStrictEqual(
      new WorkItemNotFoundError(1),
    );
  });

  it('gives a work item by its id, or null once it is gone', async () => {
    const {service, items} = setup();
    await service.addWorkItem('t1', {title: 'Schema'});

    expect(await service.getWorkItemById('w1')).toEqual(items()[0]);
    expect(await service.getWorkItemById('w9')).toBeNull();
  });
});

describe("the task's board", () => {
  it('hears of each work item added, changed or removed, after it is saved', async () => {
    const {service, boardEvents, workItemRepository} = setup();
    const told = () => boardEvents.changed.mock.calls.length;

    await service.addWorkItem('t1', {title: 'Schema'});
    expect(boardEvents.changed.mock.calls).toEqual([['t1']]);
    expect(
      (workItemRepository.createWorkItem.mock.invocationCallOrder[0] ?? 0) <
        (boardEvents.changed.mock.invocationCallOrder[0] ?? 0),
    ).toBe(true);
    await service.updateWorkItem('t1', 1, {title: 'Tables'});
    expect(told()).toBe(2);
    await service.removeWorkItem('t1', 1);
    expect(boardEvents.changed.mock.calls).toEqual([['t1'], ['t1'], ['t1']]);
    expect(
      (workItemRepository.deleteWorkItem.mock.invocationCallOrder[0] ?? 0) <
        (boardEvents.changed.mock.invocationCallOrder[2] ?? 0),
    ).toBe(true);
  });

  it('hears nothing of what is refused', async () => {
    const {service, boardEvents} = setup();
    await service.addWorkItem('t1', {title: 'Schema'});
    boardEvents.changed.mockClear();

    await expect(service.addWorkItem('t1', {title: ' '})).rejects.toStrictEqual(
      new BlankWorkItemTitleError(),
    );
    await expect(
      service.updateWorkItem('t1', 9, {title: 'x'}),
    ).rejects.toStrictEqual(new WorkItemNotFoundError(9));
    await expect(service.removeWorkItem('t1', 9)).rejects.toStrictEqual(
      new WorkItemNotFoundError(9),
    );

    expect(boardEvents.changed).not.toHaveBeenCalled();
  });
});

describe('updateWorkItem', () => {
  it('changes only what is given, and clears the milestone with null', async () => {
    const {service, workItemRepository} = setup();
    await service.addWorkItem('t1', {
      title: 'Schema',
      milestone: 1,
      goals: [1],
    });

    await service.updateWorkItem('t1', 1, {
      description: ' Two tables ',
      milestone: null,
      goals: [],
      tagIds: ['db'],
    });

    expect(workItemRepository.updateWorkItem).toHaveBeenCalledWith('w1', {
      description: 'Two tables',
      milestoneId: null,
      goalIds: [],
      tagIds: ['db'],
    });
  });

  it('refuses a work item it lacks, or a blank title', async () => {
    const {service, workItemRepository} = setup();
    await service.addWorkItem('t1', {title: 'Schema'});

    await expect(
      service.updateWorkItem('t1', 2, {title: 'x'}),
    ).rejects.toStrictEqual(new WorkItemNotFoundError(2));
    await expect(
      service.updateWorkItem('t1', 1, {title: ''}),
    ).rejects.toStrictEqual(new BlankWorkItemTitleError());
    expect(workItemRepository.updateWorkItem).not.toHaveBeenCalled();
  });
});

describe('removeWorkItem', () => {
  it('stops its agents, takes what it sent back out of the combined folder with its folder, and then deletes it', async () => {
    const {
      service,
      workItemRepository,
      worktreeService,
      sessionService,
      items,
    } = setup(columns, {
      sessions: [session('s1', 'w1'), session('s2', 'w1'), session('s3', 'w2')],
    });
    await service.addWorkItem('t1', {title: 'Schema'});
    await service.addWorkItem('t1', {title: 'Service'});

    await service.removeWorkItem('t1', 1);

    expect(sessionService.stop.mock.calls.map(([id]) => id).sort()).toEqual([
      's1',
      's2',
    ]);
    expect(worktreeService.removeItemFolder.mock.calls).toEqual([
      ['w1', {takeOut: true}],
    ]);
    expect(workItemRepository.deleteWorkItem.mock.calls).toEqual([['w1']]);
    const order = (mock: {mock: {invocationCallOrder: number[]}}) =>
      mock.mock.invocationCallOrder[0] ?? Number.NaN;
    expect(order(sessionService.stop)).toBeLessThan(
      order(worktreeService.removeItemFolder),
    );
    expect(order(worktreeService.removeItemFolder)).toBeLessThan(
      order(workItemRepository.deleteWorkItem),
    );
    expect(items().map(i => i.title)).toEqual(['Service']);
  });

  it('refuses a number the task lacks, stopping and removing nothing', async () => {
    const {service, worktreeService, sessionService} = setup(columns, {
      sessions: [session('s1', 'w1')],
    });
    await service.addWorkItem('t1', {title: 'Schema'});
    await service.removeWorkItem('t1', 1);
    sessionService.stop.mockClear();
    worktreeService.removeItemFolder.mockClear();

    await expect(service.removeWorkItem('t1', 1)).rejects.toStrictEqual(
      new WorkItemNotFoundError(1),
    );
    expect(sessionService.stop).not.toHaveBeenCalled();
    expect(worktreeService.removeItemFolder).not.toHaveBeenCalled();
  });
});
