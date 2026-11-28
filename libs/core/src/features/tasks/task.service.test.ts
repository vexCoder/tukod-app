import type {
  ColumnRecord,
  ProjectRecord,
  ProjectRepository,
  TaskRecord,
  TaskRepository,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {ProjectNotFoundError} from '../projects/project.errors';
import type {ColumnService} from './column.service';
import {BlankTaskTitleError, TaskNotFoundError} from './task.errors';
import {TaskService} from './task.service';

const now = new Date(Date.UTC(2026, 10, 28, 12, 0));
const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};

const project: ProjectRecord = {
  id: 'p1',
  name: 'tukod',
  key: 'TUK',
  path: '/work/tukod',
  baseBranch: 'dev',
  ...stamped,
};

const columns: ColumnRecord[] = ['todo', 'doing', 'done'].map((id, at) => ({
  id,
  projectId: 'p1',
  name: id,
  position: at + 1,
  ...stamped,
}));

const task = (id: string, changes: Partial<TaskRecord> = {}): TaskRecord => ({
  id,
  projectId: 'p1',
  number: Number(id.replace(/\D/g, '')) || 9,
  title: id,
  goal: '',
  scope: '',
  cancelledAt: null,
  ...stamped,
  ...changes,
});

/** A work item of task `t1` in the given column, approved or not. */
const item = (
  number: number,
  columnId: string | null,
  approvedAt: Date | null = null,
): WorkItemRecord => ({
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
  approvedAt,
  ...stamped,
});

/**
 * Mocks that answer the way the real ones do: `p1` is the only project, its
 * board is todo, doing, done, and `stored` and `items` are what is saved.
 */
function setup(
  stored: TaskRecord[] = [],
  items: WorkItemRecord[] = [],
  board: ColumnRecord[] = columns,
) {
  let tasks = [...stored];
  const projectRepository = {
    getProject: vi
      .fn<ProjectRepository['getProject']>()
      .mockImplementation(id => Promise.resolve(id === 'p1' ? project : null)),
  };
  const taskRepository = {
    createTask: vi
      .fn<TaskRepository['createTask']>()
      .mockImplementation(input => {
        const created = task('t-new', {
          ...input,
          createdAt: now,
          updatedAt: now,
        });
        tasks.push(created);
        return Promise.resolve(created);
      }),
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
    updateTask: vi
      .fn<TaskRepository['updateTask']>()
      .mockImplementation((id, changes) => {
        const found = tasks.find(t => t.id === id);
        if (!found) return Promise.resolve(false);
        tasks = tasks.map(t => (t.id === id ? {...t, ...changes} : t));
        return Promise.resolve(true);
      }),
    deleteTask: vi.fn<TaskRepository['deleteTask']>().mockImplementation(id => {
      const before = tasks.length;
      tasks = tasks.filter(t => t.id !== id);
      return Promise.resolve(tasks.length < before);
    }),
  };
  const workItemRepository = {
    listWorkItemsByTask: vi
      .fn<WorkItemRepository['listWorkItemsByTask']>()
      .mockImplementation(taskId =>
        Promise.resolve(items.filter(i => i.taskId === taskId)),
      ),
  };
  const columnService = {
    listColumns: vi.fn<ColumnService['listColumns']>().mockResolvedValue(board),
  };
  // TaskService only uses these methods, so only those are mocked.
  const service = new TaskService({
    projectRepository: projectRepository as unknown as ProjectRepository,
    taskRepository: taskRepository as unknown as TaskRepository,
    workItemRepository: workItemRepository as unknown as WorkItemRepository,
    columnService: columnService as unknown as ColumnService,
  });
  return {service, taskRepository, columnService, tasks: () => tasks};
}

beforeEach(() => {
  vi.useFakeTimers({toFake: ['Date']});
  vi.setSystemTime(now);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('createTask', () => {
  it('saves the title, goal and scope trimmed, and starts in planning', async () => {
    const {service, taskRepository} = setup();

    const created = await service.createTask('p1', {
      title: ' Sessions ',
      goal: ' Talk to the agent ',
      scope: ' No UI ',
    });

    expect(taskRepository.createTask).toHaveBeenCalledWith({
      projectId: 'p1',
      title: 'Sessions',
      goal: 'Talk to the agent',
      scope: 'No UI',
    });
    expect(created).toEqual({
      ...task('t-new', {
        title: 'Sessions',
        goal: 'Talk to the agent',
        scope: 'No UI',
        createdAt: now,
        updatedAt: now,
      }),
      key: 'TUK-9',
      status: 'planning',
    });
  });

  it('leaves a goal and scope not given empty', async () => {
    const {service, taskRepository} = setup();

    await service.createTask('p1', {title: 'Sessions'});

    expect(taskRepository.createTask).toHaveBeenCalledWith({
      projectId: 'p1',
      title: 'Sessions',
      goal: '',
      scope: '',
    });
  });

  it('refuses a blank title, or a project that does not exist, and saves nothing', async () => {
    const {service, taskRepository} = setup();

    await expect(service.createTask('p1', {title: '  '})).rejects.toStrictEqual(
      new BlankTaskTitleError(),
    );
    await expect(
      service.createTask('nope', {title: 'x'}),
    ).rejects.toStrictEqual(new ProjectNotFoundError('nope'));
    expect(taskRepository.createTask).not.toHaveBeenCalled();
  });
});

describe('status', () => {
  const statusWith = async (
    items: WorkItemRecord[],
    changes: Partial<TaskRecord> = {},
  ) => {
    const {service} = setup([task('t1', changes)], items);
    return (await service.getTask('t1'))?.status;
  };

  it('is planning with no work items, or while none has left the first column', async () => {
    expect(await statusWith([])).toBe('planning');
    expect(await statusWith([item(1, 'todo'), item(2, 'todo')])).toBe(
      'planning',
    );
  });

  it('is in progress once one has started and not all are done', async () => {
    expect(await statusWith([item(1, 'doing'), item(2, 'todo')])).toBe(
      'in_progress',
    );
    expect(await statusWith([item(1, 'done'), item(2, 'todo')])).toBe(
      'in_progress',
    );
  });

  it('is done once every one is in the last column', async () => {
    expect(await statusWith([item(1, 'done'), item(2, 'done')])).toBe('done');
  });

  it('is approved once every one is approved, wherever they are', async () => {
    expect(
      await statusWith([item(1, 'done', now), item(2, 'doing', now)]),
    ).toBe('approved');
    expect(await statusWith([item(1, 'done', now), item(2, 'done')])).toBe(
      'done',
    );
  });

  it('is planning on a board with no columns, and a work item in no column has not started', async () => {
    const {service} = setup([task('t1')], [item(1, null), item(2, null)], []);
    expect((await service.getTask('t1'))?.status).toBe('planning');
    expect(await statusWith([item(1, null), item(2, 'todo')])).toBe('planning');
    expect(await statusWith([item(1, null), item(2, 'doing')])).toBe(
      'in_progress',
    );
    expect(await statusWith([item(1, null), item(2, 'done')])).toBe(
      'in_progress',
    );
  });

  it('is cancelled once dropped, whatever its work items say', async () => {
    expect(await statusWith([item(1, 'done', now)], {cancelledAt: now})).toBe(
      'cancelled',
    );
  });
});

describe('getTask and listTasks', () => {
  it('gives a task with its status, or null when there is none', async () => {
    const {service, columnService} = setup([task('t1')], [item(1, 'doing')]);

    expect(await service.getTask('t1')).toEqual({
      ...task('t1'),
      key: 'TUK-1',
      status: 'in_progress',
    });
    expect(columnService.listColumns).toHaveBeenCalledWith('p1');
    expect(await service.getTask('nope')).toBeNull();
  });

  it("lists a project's tasks, each with its own status", async () => {
    const {service} = setup(
      [task('t1'), task('t2'), task('elsewhere', {projectId: 'p2'})],
      [item(1, 'done')],
    );

    expect((await service.listTasks('p1')).map(t => [t.key, t.status])).toEqual(
      [
        ['TUK-1', 'done'],
        ['TUK-2', 'planning'],
      ],
    );
  });

  it("finds a task by its key, only in the project's own key", async () => {
    const {service} = setup([task('t1'), task('t2')], [item(1, 'doing')]);

    expect(await service.getTaskByKey('p1', 'TUK-2')).toEqual({
      ...task('t2'),
      key: 'TUK-2',
      status: 'planning',
    });
    expect((await service.getTaskByKey('p1', 'TUK-1'))?.status).toBe(
      'in_progress',
    );
    for (const key of [
      'TUK-3',
      'OTH-1',
      'TUK1',
      'tuk-1',
      'TUK-0',
      'TUK-01',
      '',
    ]) {
      expect(await service.getTaskByKey('p1', key)).toBeNull();
    }
    expect(await service.getTaskByKey('nope', 'TUK-1')).toBeNull();
  });

  it('lists nothing, without making the board, for a project with no tasks', async () => {
    const {service, columnService} = setup();

    expect(await service.listTasks('p1')).toEqual([]);
    expect(columnService.listColumns).not.toHaveBeenCalled();
  });
});

describe('updateTask', () => {
  it('changes only what is given, trimmed', async () => {
    const {service, taskRepository} = setup([task('t1')]);

    await service.updateTask('t1', {goal: ' Talk to any agent '});

    expect(taskRepository.updateTask).toHaveBeenCalledWith('t1', {
      goal: 'Talk to any agent',
    });
  });

  it('refuses a blank title, or a task that does not exist', async () => {
    const {service, taskRepository} = setup([task('t1')]);

    await expect(service.updateTask('t1', {title: ' '})).rejects.toStrictEqual(
      new BlankTaskTitleError(),
    );
    expect(taskRepository.updateTask).not.toHaveBeenCalled();
    await expect(
      service.updateTask('nope', {title: 'x'}),
    ).rejects.toStrictEqual(new TaskNotFoundError('nope'));
  });
});

describe('cancel, restore and remove', () => {
  it('cancels a task now, and keeps when it was first cancelled', async () => {
    const {service, tasks, taskRepository} = setup([task('t1')]);

    await service.cancelTask('t1');
    vi.setSystemTime(new Date(now.getTime() + 60_000));
    await service.cancelTask('t1');

    expect(tasks()[0]?.cancelledAt).toEqual(now);
    expect(taskRepository.updateTask).toHaveBeenCalledOnce();
  });

  it('restores a cancelled task', async () => {
    const {service, tasks} = setup([task('t1', {cancelledAt: now})]);

    await service.restoreTask('t1');

    expect(tasks()[0]?.cancelledAt).toBeNull();
  });

  it('removes a task', async () => {
    const {service, tasks} = setup([task('t1'), task('t2')]);

    await service.removeTask('t1');

    expect(tasks().map(t => t.id)).toEqual(['t2']);
  });

  it('refuses a task that does not exist', async () => {
    const {service} = setup();

    for (const call of [
      service.cancelTask('nope'),
      service.restoreTask('nope'),
      service.removeTask('nope'),
    ]) {
      await expect(call).rejects.toStrictEqual(new TaskNotFoundError('nope'));
    }
  });
});
