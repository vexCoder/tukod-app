import {join} from 'node:path';
import type {
  ColumnCategory,
  ColumnRecord,
  ProjectRecord,
  ProjectRepository,
  TaskRecord,
  TaskRepository,
  WorkflowRecord,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import type {Git} from '@tukod/infra-git';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import type {Locks} from '../boards/locks';
import {ProjectNotFoundError} from '../projects/project.errors';
import type {SessionService, SessionState} from '../sessions/session.service';
import {WorkflowNotFoundError} from '../workflows/workflow.errors';
import type {WorkflowService} from '../workflows/workflow.service';
import {
  BlankTaskTitleError,
  NoBaseBranchError,
  NoWorktreeError,
  TaskNotFoundError,
} from './task.errors';
import {TaskService} from './task.service';

const now = new Date(Date.UTC(2026, 10, 28, 12, 0));
const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};
const root = join('/data', 'worktrees');

const project: ProjectRecord = {
  id: 'p1',
  name: 'tukod',
  key: 'TUK',
  path: '/work/tukod',
  folders: [],
  baseBranch: 'dev',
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
  x: 0,
  y: 0,
  kind: 'manual',
  category,
  color: 'gray',
  prompt: '',
  canEdit: false,
  session: 'item',
  onEnter: [],
  onLeave: [],
  ...stamped,
});

/** Two columns of each kind, so status can't follow from position alone. */
const columns: ColumnRecord[] = [
  column('backlog', 'unstarted', 1),
  column('todo', 'unstarted', 2),
  column('doing', 'started', 3),
  column('review', 'started', 4),
  column('done', 'done', 5),
  column('shipped', 'done', 6),
];

const workflow = (id: string): WorkflowRecord => ({
  id,
  name: id,
  taskId: null,
  ...stamped,
});

const task = (id: string, changes: Partial<TaskRecord> = {}): TaskRecord => ({
  id,
  projectId: 'p1',
  number: Number(id.replace(/\D/g, '')) || 9,
  title: id,
  goal: '',
  scope: '',
  type: 'feat',
  cancelledAt: null,
  worktreePath: null,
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
  tagIds: [],
  approvedAt,
  outcome: null,
  pendingTransitionId: null,
  ...stamped,
});

const session = (id: string, workItemId: string): SessionState => ({
  id,
  projectId: 'p1',
  workItemId,
  columnId: null,
  agent: 'fake',
  agentSessionId: null,
  status: 'working',
  queued: [],
  ...stamped,
});

/**
 * Mocks that answer the way the real ones do: `p1` is the only project, every
 * task's board has `board` for columns, `saved` are the saved workflows, and
 * `stored` and `items` are what is saved, the work items with `sessions`.
 * The repo has `branches`; git makes and removes worktrees without a word.
 * The locks run work as it comes.
 */
function setup(
  stored: TaskRecord[] = [],
  items: WorkItemRecord[] = [],
  board: ColumnRecord[] = columns,
  saved: WorkflowRecord[] = [workflow('wf1'), workflow('wf2')],
  {
    branches = ['dev', 'main'],
    sessions = [],
  }: {branches?: string[]; sessions?: SessionState[]} = {},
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
  const workflowService = {
    listBoardColumns: vi
      .fn<WorkflowService['listBoardColumns']>()
      .mockResolvedValue(board),
    // Like the real one: the one given if it is saved, else the first saved.
    workflowForNewTask: vi
      .fn<WorkflowService['workflowForNewTask']>()
      .mockImplementation(id => {
        if (id === undefined) return Promise.resolve(saved[0] ?? null);
        const found = saved.find(w => w.id === id);
        return found
          ? Promise.resolve(found)
          : Promise.reject(new WorkflowNotFoundError(id));
      }),
    makeBoard: vi
      .fn<WorkflowService['makeBoard']>()
      .mockImplementation(taskId =>
        Promise.resolve({
          workflow: {...workflow('board'), taskId},
          columns: board,
          transitions: [],
        }),
      ),
  };
  const sessionService = {
    listWorkItemSessions: vi
      .fn<SessionService['listWorkItemSessions']>()
      .mockImplementation(id =>
        Promise.resolve(sessions.filter(s => s.workItemId === id)),
      ),
    stop: vi.fn<SessionService['stop']>().mockResolvedValue(),
  };
  const git = {
    listBranches: vi.fn<Git['listBranches']>().mockResolvedValue(branches),
    addWorktree: vi.fn<Git['addWorktree']>().mockResolvedValue(),
    removeWorktree: vi.fn<Git['removeWorktree']>().mockResolvedValue(),
  };
  const locks = {
    run: vi
      .fn<(key: string, work: () => Promise<unknown>) => Promise<unknown>>()
      .mockImplementation((_, work) => work()),
  };
  // TaskService only uses these methods, so only those are mocked.
  const service = new TaskService({
    projectRepository: projectRepository as unknown as ProjectRepository,
    taskRepository: taskRepository as unknown as TaskRepository,
    workItemRepository: workItemRepository as unknown as WorkItemRepository,
    workflowService: workflowService as unknown as WorkflowService,
    sessionService: sessionService as unknown as SessionService,
    git: git as unknown as Git,
    locks: locks as unknown as Locks,
    worktreeRoot: root,
  });
  return {
    service,
    taskRepository,
    workflowService,
    sessionService,
    git,
    locks,
    tasks: () => tasks,
  };
}

beforeEach(() => {
  vi.useFakeTimers({toFake: ['Date']});
  vi.setSystemTime(now);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('createTask', () => {
  it('saves the title, goal and scope trimmed, and its type, and starts in planning', async () => {
    const {service, taskRepository} = setup();

    const created = await service.createTask('p1', {
      type: 'chore',
      title: ' Sessions ',
      goal: ' Talk to the agent ',
      scope: ' No UI ',
    });

    expect(taskRepository.createTask).toHaveBeenCalledWith({
      projectId: 'p1',
      title: 'Sessions',
      goal: 'Talk to the agent',
      scope: 'No UI',
      type: 'chore',
    });
    expect(created).toEqual({
      ...task('t-new', {
        title: 'Sessions',
        goal: 'Talk to the agent',
        scope: 'No UI',
        type: 'chore',
        worktreePath: join(root, 'TUK', 'TUK-9'),
        createdAt: now,
        updatedAt: now,
      }),
      key: 'TUK-9',
      status: 'planning',
    });
  });

  it("makes its worktree from the project's base branch, in a folder named after its key inside the project's, and saves where", async () => {
    const {service, git, taskRepository, tasks} = setup();

    const created = await service.createTask('p1', {
      type: 'feat',
      title: 'Sessions',
    });

    const path = join(root, 'TUK', 'TUK-9');
    expect(git.listBranches).toHaveBeenCalledWith('/work/tukod');
    expect(git.addWorktree.mock.calls).toEqual([['/work/tukod', path, 'dev']]);
    expect(taskRepository.updateTask).toHaveBeenCalledWith(created.id, {
      worktreePath: path,
    });
    expect(tasks()[0]?.worktreePath).toBe(path);
  });

  it('makes its worktree from the branch it is given, as the agent says', async () => {
    const {service, git} = setup([], [], columns, undefined, {
      branches: ['dev', 'k8s-dev-deploy'],
    });

    await service.createTask('p1', {
      type: 'feat',
      title: 'Sessions',
      from: ' k8s-dev-deploy ',
    });

    expect(git.addWorktree.mock.calls).toEqual([
      ['/work/tukod', join(root, 'TUK', 'TUK-9'), 'k8s-dev-deploy'],
    ]);
  });

  it('refuses a branch to start from that isn’t there, making nothing', async () => {
    const {service, git, taskRepository} = setup();

    await expect(
      service.createTask('p1', {type: 'feat', title: 'Sessions', from: 'nope'}),
    ).rejects.toStrictEqual(new NoBaseBranchError('nope'));
    expect(taskRepository.createTask).not.toHaveBeenCalled();
    expect(git.addWorktree).not.toHaveBeenCalled();
  });

  it("refuses a project whose base branch isn't there, making nothing", async () => {
    const {service, git, taskRepository} = setup([], [], columns, undefined, {
      branches: ['main'],
    });

    await expect(
      service.createTask('p1', {type: 'feat', title: 'Sessions'}),
    ).rejects.toStrictEqual(new NoBaseBranchError('dev'));
    expect(taskRepository.createTask).not.toHaveBeenCalled();
    expect(git.addWorktree).not.toHaveBeenCalled();
  });

  it("doesn't keep the task when its worktree can't be made, and says why", async () => {
    const {service, git, workflowService, tasks} = setup();
    const refused = new Error(
      "fatal: '/data/worktrees/TUK/TUK-9' already exists",
    );
    git.addWorktree.mockRejectedValue(refused);

    await expect(
      service.createTask('p1', {type: 'feat', title: 'Sessions'}),
    ).rejects.toBe(refused);
    expect(tasks()).toEqual([]);
    expect(workflowService.makeBoard).not.toHaveBeenCalled();
  });

  it('leaves a goal and scope not given empty', async () => {
    const {service, taskRepository} = setup();

    await service.createTask('p1', {type: 'feat', title: 'Sessions'});

    expect(taskRepository.createTask).toHaveBeenCalledWith({
      projectId: 'p1',
      title: 'Sessions',
      goal: '',
      scope: '',
      type: 'feat',
    });
  });

  it('refuses a blank title, or a project that does not exist, and saves nothing', async () => {
    const {service, taskRepository} = setup();

    await expect(
      service.createTask('p1', {type: 'feat', title: '  '}),
    ).rejects.toStrictEqual(new BlankTaskTitleError());
    await expect(
      service.createTask('nope', {type: 'feat', title: 'x'}),
    ).rejects.toStrictEqual(new ProjectNotFoundError('nope'));
    expect(taskRepository.createTask).not.toHaveBeenCalled();
  });

  it('gives the task a board copied from the first saved workflow', async () => {
    const {service, workflowService} = setup();

    const created = await service.createTask('p1', {
      type: 'feat',
      title: 'Sessions',
    });

    expect(workflowService.workflowForNewTask).toHaveBeenCalledWith(undefined);
    expect(workflowService.makeBoard).toHaveBeenCalledWith(created.id, 'wf1');
  });

  it('copies the saved workflow it picks', async () => {
    const {service, workflowService} = setup();

    const created = await service.createTask('p1', {
      type: 'feat',
      title: 'Sessions',
      workflowId: 'wf2',
    });

    expect(workflowService.makeBoard).toHaveBeenCalledWith(created.id, 'wf2');
  });

  it('has no board when no workflow is saved', async () => {
    const {service, workflowService, taskRepository} = setup([], [], [], []);

    await service.createTask('p1', {type: 'feat', title: 'Sessions'});

    expect(taskRepository.createTask).toHaveBeenCalledOnce();
    expect(workflowService.makeBoard).not.toHaveBeenCalled();
  });

  it("refuses a workflow that isn't saved, and saves nothing", async () => {
    const {service, workflowService, taskRepository} = setup();

    await expect(
      service.createTask('p1', {
        type: 'feat',
        title: 'Sessions',
        workflowId: 'nope',
      }),
    ).rejects.toStrictEqual(new WorkflowNotFoundError('nope'));
    expect(taskRepository.createTask).not.toHaveBeenCalled();
    expect(workflowService.makeBoard).not.toHaveBeenCalled();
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

  it("is planning with no work items, or while every one is in a column that hasn't started", async () => {
    expect(await statusWith([])).toBe('planning');
    expect(await statusWith([item(1, 'backlog'), item(2, 'todo')])).toBe(
      'planning',
    );
  });

  it('is in progress once one is in a started or done column, and not all are done', async () => {
    expect(await statusWith([item(1, 'review'), item(2, 'backlog')])).toBe(
      'in_progress',
    );
    expect(await statusWith([item(1, 'shipped'), item(2, 'todo')])).toBe(
      'in_progress',
    );
    expect(await statusWith([item(1, 'done'), item(2, 'doing')])).toBe(
      'in_progress',
    );
  });

  it('is done once every one is in a done column, whichever', async () => {
    expect(await statusWith([item(1, 'done'), item(2, 'shipped')])).toBe(
      'done',
    );
  });

  it('is approved once every one is approved, wherever they are', async () => {
    expect(
      await statusWith([item(1, 'done', now), item(2, 'doing', now)]),
    ).toBe('approved');
    expect(await statusWith([item(1, 'done', now), item(2, 'done')])).toBe(
      'done',
    );
  });

  it("is planning with no board, and a work item in no column hasn't started", async () => {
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
    const {service, workflowService} = setup([task('t1')], [item(1, 'doing')]);

    expect(await service.getTask('t1')).toEqual({
      ...task('t1'),
      key: 'TUK-1',
      status: 'in_progress',
    });
    expect(workflowService.listBoardColumns).toHaveBeenCalledWith('t1');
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

  it('lists nothing, without reading a board, for a project with no tasks', async () => {
    const {service, workflowService} = setup();

    expect(await service.listTasks('p1')).toEqual([]);
    expect(workflowService.listBoardColumns).not.toHaveBeenCalled();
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

  it("stops the turns of its work items' agents when cancelled, keeping its worktree", async () => {
    const {service, sessionService, git, tasks} = setup(
      [task('t1', {worktreePath: '/wt/TUK-1'})],
      [item(1, 'doing'), item(2, 'review')],
      columns,
      undefined,
      {
        sessions: [
          session('s1', 'w1'),
          session('s2', 'w2'),
          session('s3', 'w1'),
          session('other', 'w9'),
        ],
      },
    );

    await service.cancelTask('t1');

    expect(sessionService.stop.mock.calls.map(([id]) => id).sort()).toEqual([
      's1',
      's2',
      's3',
    ]);
    expect(git.removeWorktree).not.toHaveBeenCalled();
    expect(tasks()[0]?.worktreePath).toBe('/wt/TUK-1');
  });

  it('restores a cancelled task', async () => {
    const {service, tasks} = setup([task('t1', {cancelledAt: now})]);

    await service.restoreTask('t1');

    expect(tasks()[0]?.cancelledAt).toBeNull();
  });

  it('removes a task, stopping its agents and removing its worktree first', async () => {
    const {service, tasks, git, sessionService, taskRepository, locks} = setup(
      [task('t1', {worktreePath: '/wt/TUK-1'}), task('t2')],
      [item(1, 'doing')],
      columns,
      undefined,
      {sessions: [session('s1', 'w1')]},
    );

    await service.removeTask('t1');

    expect(tasks().map(t => t.id)).toEqual(['t2']);
    expect(sessionService.stop).toHaveBeenCalledWith('s1');
    expect(git.removeWorktree.mock.calls).toEqual([
      ['/work/tukod', '/wt/TUK-1'],
    ]);
    const removed = git.removeWorktree.mock.invocationCallOrder[0] ?? 0;
    expect(sessionService.stop.mock.invocationCallOrder[0]).toBeLessThan(
      removed,
    );
    expect(removed).toBeLessThan(
      taskRepository.deleteTask.mock.invocationCallOrder[0] ?? 0,
    );
    expect(locks.run).toHaveBeenCalledWith('worktree:t1', expect.any(Function));
  });

  it('removes a task whose worktree is gone already without git', async () => {
    const {service, tasks, git} = setup([task('t1')]);

    await service.removeTask('t1');

    expect(tasks()).toEqual([]);
    expect(git.removeWorktree).not.toHaveBeenCalled();
  });

  it("keeps a task whose worktree git won't remove, and says why", async () => {
    const {service, tasks, git} = setup([
      task('t1', {worktreePath: '/wt/TUK-1'}),
    ]);
    const refused = new Error('error: failed to delete: Permission denied');
    git.removeWorktree.mockRejectedValue(refused);

    await expect(service.removeTask('t1')).rejects.toBe(refused);
    expect(tasks().map(t => t.id)).toEqual(['t1']);
  });

  it('refuses a task that does not exist', async () => {
    const {service} = setup();

    for (const call of [
      service.cancelTask('nope'),
      service.restoreTask('nope'),
      service.removeTask('nope'),
      service.removeWorktree('nope'),
    ]) {
      await expect(call).rejects.toStrictEqual(new TaskNotFoundError('nope'));
    }
  });
});

describe('removeWorktree', () => {
  it('removes the worktree, forgets it, and says where it was', async () => {
    const {service, tasks, git, locks} = setup([
      task('t1', {worktreePath: '/wt/TUK-1'}),
    ]);

    expect(await service.removeWorktree('t1')).toBe('/wt/TUK-1');

    expect(git.removeWorktree.mock.calls).toEqual([
      ['/work/tukod', '/wt/TUK-1'],
    ]);
    expect(tasks()[0]?.worktreePath).toBeNull();
    expect(locks.run).toHaveBeenCalledWith('worktree:t1', expect.any(Function));
  });

  it('refuses a task whose worktree is gone already', async () => {
    const {service, git} = setup([task('t1')]);

    await expect(service.removeWorktree('t1')).rejects.toStrictEqual(
      new NoWorktreeError('TUK-1'),
    );
    expect(git.removeWorktree).not.toHaveBeenCalled();
  });

  it("keeps the worktree when git won't remove it", async () => {
    const {service, tasks, git} = setup([
      task('t1', {worktreePath: '/wt/TUK-1'}),
    ]);
    git.removeWorktree.mockRejectedValue(new Error('locked'));

    await expect(service.removeWorktree('t1')).rejects.toThrowError('locked');
    expect(tasks()[0]?.worktreePath).toBe('/wt/TUK-1');
  });
});
