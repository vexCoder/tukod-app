import type {
  GoalRecord,
  GoalRepository,
  MilestoneRecord,
  MilestoneRepository,
  LabelRecord,
  LabelRepository,
  TaskRecord,
  TaskRepository,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import type {BoardEvents} from '../boards/board-events';
import {LabelNotFoundError} from '../projects/label.errors';
import {GoalNotFoundError} from './goal.errors';
import {MilestoneNotFoundError} from './milestone.errors';
import {TaskNotFoundError} from './task.errors';
import {
  BlankWorkItemTitleError,
  WorkItemActiveError,
  WorkItemNotFoundError,
} from './work-item.errors';
import {WorkItemService} from './work-item.service';

const now = new Date(Date.UTC(2026, 10, 28, 12, 0));
const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};

const task: TaskRecord = {
  id: 't1',
  projectId: 'p1',
  number: 1,
  title: 'Sessions',
  overview: '',
  scope: [],
  leftOut: '',
  type: 'feat',
  cancelledAt: null,
  worktreePath: '/wt/TUK-1',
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
  ...stamped,
};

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

const labels: LabelRecord[] = [
  {id: 'db', projectId: 'p1', name: 'db', ...stamped},
  {id: 'ui', projectId: 'p1', name: 'ui', ...stamped},
  {id: 'theirs', projectId: 'p2', name: 'db', ...stamped},
];

/**
 * Mocks that answer the way the real ones do: `t1` is the only task, with M1,
 * G1 and G2, and its work items start to do. Board events are only noted.
 */
function setup() {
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
          status: 'todo',
          request: null,
          outcome: null,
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
  const labelRepository = {
    getLabel: vi
      .fn<LabelRepository['getLabel']>()
      .mockImplementation(id =>
        Promise.resolve(labels.find(t => t.id === id) ?? null),
      ),
  };
  const boardEvents = {changed: vi.fn<BoardEvents['changed']>()};
  // WorkItemService only uses these methods, so only those are mocked.
  const service = new WorkItemService({
    taskRepository: taskRepository as unknown as TaskRepository,
    workItemRepository: workItemRepository as unknown as WorkItemRepository,
    milestoneRepository: milestoneRepository as unknown as MilestoneRepository,
    goalRepository: goalRepository as unknown as GoalRepository,
    labelRepository: labelRepository as unknown as LabelRepository,
    boardEvents: boardEvents as unknown as BoardEvents,
  });
  return {
    service,
    workItemRepository,
    boardEvents,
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
  it("adds it to do, with its text trimmed and its links as the task's own ids", async () => {
    const {service, workItemRepository} = setup();

    const item = await service.addWorkItem('t1', {
      title: ' Schema ',
      description: ' The tables ',
      milestone: 1,
      goals: [2, 1, 2],
      labelIds: ['ui', 'db', 'ui'],
    });

    expect(workItemRepository.createWorkItem).toHaveBeenCalledWith({
      taskId: 't1',
      title: 'Schema',
      description: 'The tables',
      milestoneId: 'm1',
      goalIds: ['g2', 'g1'],
      labelIds: ['ui', 'db'],
    });
    expect(item).toEqual({
      id: 'w1',
      taskId: 't1',
      number: 1,
      title: 'Schema',
      description: 'The tables',
      status: 'todo',
      request: null,
      milestoneId: 'm1',
      goalIds: ['g2', 'g1'],
      labelIds: ['ui', 'db'],
      outcome: null,
      ...stamped,
    });
  });

  it('starts with no links when none are given', async () => {
    const {service, workItemRepository} = setup();

    await service.addWorkItem('t1', {title: 'Schema'});

    expect(workItemRepository.createWorkItem).toHaveBeenCalledWith({
      taskId: 't1',
      title: 'Schema',
      description: '',
      milestoneId: null,
      goalIds: [],
      labelIds: [],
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
    await expect(add({title: 'x', labelIds: ['theirs']})).rejects.toStrictEqual(
      new LabelNotFoundError('theirs'),
    );
    expect(workItemRepository.createWorkItem).not.toHaveBeenCalled();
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
      labelIds: ['db'],
    });

    expect(workItemRepository.updateWorkItem).toHaveBeenCalledWith('w1', {
      description: 'Two tables',
      milestoneId: null,
      goalIds: [],
      labelIds: ['db'],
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
  it('deletes one to do or done, leaving the others', async () => {
    const {service, workItemRepository, items} = setup();
    for (const title of ['Schema', 'Service', 'Tools']) {
      await service.addWorkItem('t1', {title});
    }
    await workItemRepository.updateWorkItem('w2', {status: 'done'});

    await service.removeWorkItem('t1', 1);
    await service.removeWorkItem('t1', 2);

    expect(workItemRepository.deleteWorkItem.mock.calls).toEqual([
      ['w1'],
      ['w2'],
    ]);
    expect(items().map(i => i.title)).toEqual(['Tools']);
  });

  it('refuses one being done now, telling no one', async () => {
    const {service, workItemRepository, boardEvents, items} = setup();
    await service.addWorkItem('t1', {title: 'Schema'});
    await workItemRepository.updateWorkItem('w1', {status: 'active'});
    boardEvents.changed.mockClear();

    await expect(service.removeWorkItem('t1', 1)).rejects.toStrictEqual(
      new WorkItemActiveError(1),
    );
    expect(items()).toHaveLength(1);
    expect(boardEvents.changed).not.toHaveBeenCalled();
  });

  it('refuses a number the task lacks', async () => {
    const {service, workItemRepository} = setup();
    await service.addWorkItem('t1', {title: 'Schema'});
    await service.removeWorkItem('t1', 1);

    await expect(service.removeWorkItem('t1', 1)).rejects.toStrictEqual(
      new WorkItemNotFoundError(1),
    );
    expect(workItemRepository.deleteWorkItem).toHaveBeenCalledOnce();
  });
});
