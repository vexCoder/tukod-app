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
import type {GraphRunner} from '../boards/graph-runner';
import type {Locks} from '../boards/locks';
import {ProjectNotFoundError} from '../projects/project.errors';
import type {SessionService, SessionState} from '../sessions/session.service';
import {WorkflowNotFoundError} from '../workflows/workflow.errors';
import type {WorkflowService} from '../workflows/workflow.service';
import {
  BlankTaskTitleError,
  NoBaseBranchError,
  TaskNotFoundError,
} from './task.errors';
import {TaskService} from './task.service';
import type {Leftovers, WorktreeService} from './worktree.service';

const now = new Date(Date.UTC(2026, 10, 28, 12, 0));
const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};
const combined = '/data/worktrees/TUK/TUK-9/combined';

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
  category,
  color: 'gray',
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
  copiedFromId: null,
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
  approvedAt: null,
  fromBranch: 'dev',
  ...stamped,
  ...changes,
});

/** A work item of task `t1` in the given column. */
const item = (number: number, columnId: string | null): WorkItemRecord => ({
  id: `w${number}`,
  taskId: 't1',
  number,
  title: `W${number}`,
  description: '',
  columnId,
  milestoneId: null,
  goalIds: [],
  tagIds: [],
  outcome: null,
  worktreePath: null,
  sendCounts: {},
  heldSend: null,
  ...stamped,
});

/** A session of a task's named agent, busy on a turn. */
const session = (
  id: string,
  taskId: string,
  workItemId: string | null,
): SessionState => ({
  id,
  projectId: 'p1',
  taskId,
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

const none: Leftovers = {uncommitted: [], commitsOnNoBranch: 0, unsent: []};

/**
 * Mocks that answer the way the real ones do: `p1` is the only project, every
 * task's board has `board` for columns, `saved` are the saved workflows, and
 * `stored` and `items` are what is saved; `sessions` are the tasks'. The repo
 * has `branches`. The worktree service makes the combined folder at
 * `combined`, removes folders without a word, and finds `leftovers`. The
 * graph runner runs no chains, and the locks run work as it comes.
 */
function setup(
  stored: TaskRecord[] = [],
  items: WorkItemRecord[] = [],
  board: ColumnRecord[] = columns,
  saved: WorkflowRecord[] = [workflow('wf1'), workflow('wf2')],
  {
    branches = ['dev', 'main'],
    sessions = [],
    leftovers = none,
  }: {
    branches?: string[];
    sessions?: SessionState[];
    leftovers?: Leftovers;
  } = {},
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
          agents: [],
          nodes: [],
          wires: [],
        }),
      ),
  };
  const sessionService = {
    listTaskSessions: vi
      .fn<SessionService['listTaskSessions']>()
      .mockImplementation(taskId =>
        Promise.resolve(sessions.filter(s => s.taskId === taskId)),
      ),
    afterTurn: vi.fn<SessionService['afterTurn']>().mockResolvedValue(),
    stop: vi.fn<SessionService['stop']>().mockResolvedValue(),
  };
  const worktreeService = {
    makeCombined: vi
      .fn<WorktreeService['makeCombined']>()
      .mockResolvedValue(combined),
    removeAll: vi.fn<WorktreeService['removeAll']>().mockResolvedValue(),
    leftovers: vi
      .fn<WorktreeService['leftovers']>()
      .mockResolvedValue(leftovers),
  };
  const graphRunner = {
    fire: vi.fn<GraphRunner['fire']>().mockResolvedValue(),
  };
  const git = {
    listBranches: vi.fn<Git['listBranches']>().mockResolvedValue(branches),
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
    worktreeService: worktreeService as unknown as WorktreeService,
    graphRunner: graphRunner as unknown as GraphRunner,
    git: git as unknown as Git,
    locks: locks as unknown as Locks,
  });
  return {
    service,
    taskRepository,
    workflowService,
    sessionService,
    worktreeService,
    graphRunner,
    git,
    locks,
    tasks: () => tasks,
  };
}

/** When each mock was first called, to compare the order they were called in. */
const firstCall = (mock: {mock: {invocationCallOrder: number[]}}) =>
  mock.mock.invocationCallOrder[0] ?? Number.NaN;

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
      fromBranch: 'dev',
    });
    expect(created).toEqual({
      ...task('t-new', {
        title: 'Sessions',
        goal: 'Talk to the agent',
        scope: 'No UI',
        type: 'chore',
        worktreePath: combined,
        createdAt: now,
        updatedAt: now,
      }),
      key: 'TUK-9',
      status: 'planning',
    });
  });

  it("makes its combined folder from the project's usual branch, and saves where it is", async () => {
    const {service, git, worktreeService, taskRepository, tasks} = setup();

    const created = await service.createTask('p1', {
      type: 'feat',
      title: 'Sessions',
    });

    expect(git.listBranches).toHaveBeenCalledWith('/work/tukod');
    expect(worktreeService.makeCombined.mock.calls).toEqual([
      [
        project,
        task('t-new', {title: 'Sessions', createdAt: now, updatedAt: now}),
        'dev',
      ],
    ]);
    expect(taskRepository.updateTask).toHaveBeenCalledWith(created.id, {
      worktreePath: combined,
    });
    expect(tasks()[0]?.worktreePath).toBe(combined);
  });

  it('makes its combined folder from the branch it is given, as the agent says', async () => {
    const {service, worktreeService} = setup([], [], columns, undefined, {
      branches: ['dev', 'k8s-dev-deploy'],
    });

    await service.createTask('p1', {
      type: 'feat',
      title: 'Sessions',
      from: ' k8s-dev-deploy ',
    });

    expect(worktreeService.makeCombined.mock.calls.map(c => c[2])).toEqual([
      'k8s-dev-deploy',
    ]);
  });

  it('refuses a branch to start from that isn’t there, making nothing', async () => {
    const {service, worktreeService, taskRepository} = setup();

    await expect(
      service.createTask('p1', {type: 'feat', title: 'Sessions', from: 'nope'}),
    ).rejects.toStrictEqual(new NoBaseBranchError('nope'));
    expect(taskRepository.createTask).not.toHaveBeenCalled();
    expect(worktreeService.makeCombined).not.toHaveBeenCalled();
  });

  it("refuses a project whose base branch isn't there, making nothing", async () => {
    const {service, worktreeService, taskRepository} = setup(
      [],
      [],
      columns,
      undefined,
      {branches: ['main']},
    );

    await expect(
      service.createTask('p1', {type: 'feat', title: 'Sessions'}),
    ).rejects.toStrictEqual(new NoBaseBranchError('dev'));
    expect(taskRepository.createTask).not.toHaveBeenCalled();
    expect(worktreeService.makeCombined).not.toHaveBeenCalled();
  });

  it("doesn't keep the task when its combined folder can't be made, and says why", async () => {
    const {service, worktreeService, workflowService, taskRepository, tasks} =
      setup();
    const refused = new Error(
      "fatal: '/data/worktrees/TUK/TUK-9/combined' already exists",
    );
    worktreeService.makeCombined.mockRejectedValue(refused);

    await expect(
      service.createTask('p1', {type: 'feat', title: 'Sessions'}),
    ).rejects.toBe(refused);
    expect(taskRepository.deleteTask).toHaveBeenCalledWith('t-new');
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
      fromBranch: 'dev',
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
    const {service, workflowService, worktreeService, taskRepository} = setup();

    await expect(
      service.createTask('p1', {
        type: 'feat',
        title: 'Sessions',
        workflowId: 'nope',
      }),
    ).rejects.toStrictEqual(new WorkflowNotFoundError('nope'));
    expect(taskRepository.createTask).not.toHaveBeenCalled();
    expect(worktreeService.makeCombined).not.toHaveBeenCalled();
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

  it('is approved once the person approved it, wherever its work items are', async () => {
    expect(
      await statusWith([item(1, 'doing'), item(2, 'todo')], {approvedAt: now}),
    ).toBe('approved');
    expect(await statusWith([], {approvedAt: now})).toBe('approved');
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
    expect(await statusWith([item(1, 'done')], {cancelledAt: now})).toBe(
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

  it('stops the turns of its agents when cancelled, keeping its folders', async () => {
    const {service, sessionService, worktreeService, tasks} = setup(
      [task('t1', {worktreePath: '/wt/TUK-1/combined'})],
      [item(1, 'doing'), item(2, 'review')],
      columns,
      undefined,
      {
        sessions: [
          session('s1', 't1', 'w1'),
          session('s2', 't1', 'w2'),
          session('s3', 't1', null),
          session('other', 't2', 'w9'),
        ],
      },
    );

    await service.cancelTask('t1');

    expect(sessionService.stop.mock.calls.map(([id]) => id).sort()).toEqual([
      's1',
      's2',
      's3',
    ]);
    expect(worktreeService.removeAll).not.toHaveBeenCalled();
    expect(tasks()[0]?.worktreePath).toBe('/wt/TUK-1/combined');
  });

  it('restores a cancelled task', async () => {
    const {service, tasks} = setup([task('t1', {cancelledAt: now})]);

    await service.restoreTask('t1');

    expect(tasks()[0]?.cancelledAt).toBeNull();
  });

  it('removes a task, stopping its agents and removing its folders and their snapshots first', async () => {
    const {
      service,
      tasks,
      worktreeService,
      sessionService,
      taskRepository,
      locks,
    } = setup(
      [task('t1'), task('t2')],
      [item(1, 'doing')],
      columns,
      undefined,
      {
        sessions: [session('s1', 't1', 'w1'), session('s2', 't2', null)],
      },
    );

    await service.removeTask('t1');

    expect(tasks().map(t => t.id)).toEqual(['t2']);
    expect(sessionService.stop.mock.calls).toEqual([['s1']]);
    expect(worktreeService.removeAll.mock.calls).toEqual([
      ['t1', {forget: true}],
    ]);
    expect(firstCall(sessionService.stop)).toBeLessThan(
      firstCall(worktreeService.removeAll),
    );
    expect(firstCall(worktreeService.removeAll)).toBeLessThan(
      firstCall(taskRepository.deleteTask),
    );
    expect(locks.run).toHaveBeenCalledWith('worktree:t1', expect.any(Function));
  });

  it("keeps a task whose folders can't be removed, and says why", async () => {
    const {service, tasks, worktreeService} = setup([task('t1')]);
    const refused = new Error('error: failed to delete: Permission denied');
    worktreeService.removeAll.mockRejectedValue(refused);

    await expect(service.removeTask('t1')).rejects.toBe(refused);
    expect(tasks().map(t => t.id)).toEqual(['t1']);
  });

  it('refuses a task that does not exist', async () => {
    const {service, worktreeService} = setup();

    for (const call of [
      service.cancelTask('nope'),
      service.restoreTask('nope'),
      service.removeTask('nope'),
      service.approveTask('nope'),
    ]) {
      await expect(call).rejects.toStrictEqual(new TaskNotFoundError('nope'));
    }
    expect(worktreeService.removeAll).not.toHaveBeenCalled();
  });
});

describe('approveTask', () => {
  const busy = [
    session('s1', 't1', 'w1'),
    session('s2', 't1', null),
    session('other', 't2', 'w9'),
  ];

  it("runs End's chains, waits for its agents, and with nothing to lose stops them, removes its folders and approves it", async () => {
    const {
      service,
      graphRunner,
      sessionService,
      worktreeService,
      taskRepository,
      tasks,
    } = setup([task('t1'), task('t2')], [], columns, undefined, {
      sessions: busy,
    });

    expect(await service.approveTask('t1')).toEqual({
      approved: true,
      leftovers: none,
    });

    expect(graphRunner.fire.mock.calls).toEqual([['t1', 'end', {item: null}]]);
    expect(
      sessionService.afterTurn.mock.calls.map(([id]) => id).sort(),
    ).toEqual(['s1', 's2']);
    expect(worktreeService.leftovers.mock.calls).toEqual([['t1']]);
    expect(sessionService.stop.mock.calls.map(([id]) => id).sort()).toEqual([
      's1',
      's2',
    ]);
    expect(worktreeService.removeAll.mock.calls).toEqual([
      ['t1', {forget: false}],
    ]);
    expect(tasks()[0]?.approvedAt).toEqual(now);
    expect(firstCall(graphRunner.fire)).toBeLessThan(
      firstCall(sessionService.afterTurn),
    );
    expect(firstCall(sessionService.afterTurn)).toBeLessThan(
      firstCall(worktreeService.leftovers),
    );
    expect(firstCall(worktreeService.leftovers)).toBeLessThan(
      firstCall(sessionService.stop),
    );
    expect(firstCall(sessionService.stop)).toBeLessThan(
      firstCall(worktreeService.removeAll),
    );
    expect(firstCall(worktreeService.removeAll)).toBeLessThan(
      firstCall(taskRepository.updateTask),
    );
    expect((await service.getTask('t1'))?.status).toBe('approved');
  });

  it("looks for what would be lost only once its agents' turns are over", async () => {
    const {service, sessionService, worktreeService} = setup(
      [task('t1')],
      [],
      columns,
      undefined,
      {sessions: busy},
    );
    const turnsOver: Array<() => void> = [];
    sessionService.afterTurn.mockImplementation(
      () =>
        new Promise(resolve => {
          turnsOver.push(resolve);
        }),
    );

    const approving = service.approveTask('t1');
    await vi.waitFor(() => expect(turnsOver).toHaveLength(2));
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(worktreeService.leftovers).not.toHaveBeenCalled();
    turnsOver.shift()?.();
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(worktreeService.leftovers).not.toHaveBeenCalled();
    turnsOver.shift()?.();

    expect(await approving).toMatchObject({approved: true});
    expect(worktreeService.leftovers).toHaveBeenCalledOnce();
  });

  it('removes its folders and approves it one at a time with removing it', async () => {
    const {service, locks} = setup([task('t1')]);

    await service.approveTask('t1');

    expect(locks.run).toHaveBeenCalledWith('worktree:t1', expect.any(Function));
  });

  it('is not approved while something would be lost, and says what; nothing is stopped or removed', async () => {
    for (const leftovers of [
      {
        uncommitted: ['src/a.ts', 'old.ts (deleted)'],
        commitsOnNoBranch: 0,
        unsent: [],
      },
      {uncommitted: [], commitsOnNoBranch: 2, unsent: []},
      {
        uncommitted: [],
        commitsOnNoBranch: 0,
        unsent: [{number: 3, files: ['b.ts']}],
      },
    ]) {
      const {service, sessionService, worktreeService, tasks} = setup(
        [task('t1')],
        [],
        columns,
        undefined,
        {sessions: busy, leftovers},
      );

      expect(await service.approveTask('t1')).toEqual({
        approved: false,
        leftovers,
      });
      expect(sessionService.stop).not.toHaveBeenCalled();
      expect(worktreeService.removeAll).not.toHaveBeenCalled();
      expect(tasks()[0]?.approvedAt).toBeNull();
      expect((await service.getTask('t1'))?.status).not.toBe('approved');
    }
  });

  it('approves it anyway when asked again with anyway, running End only the first time', async () => {
    const leftovers = {
      uncommitted: ['src/a.ts'],
      commitsOnNoBranch: 1,
      unsent: [],
    };
    const {service, graphRunner, sessionService, worktreeService, tasks} =
      setup([task('t1')], [], columns, undefined, {sessions: busy, leftovers});

    await service.approveTask('t1');
    expect(await service.approveTask('t1', {anyway: true})).toEqual({
      approved: true,
      leftovers: none,
    });

    expect(graphRunner.fire).toHaveBeenCalledOnce();
    expect(sessionService.stop.mock.calls.map(([id]) => id).sort()).toEqual([
      's1',
      's2',
    ]);
    expect(worktreeService.removeAll.mock.calls).toEqual([
      ['t1', {forget: false}],
    ]);
    expect(tasks()[0]?.approvedAt).toEqual(now);
  });

  it("runs End's chains and waits for its agents even when approved anyway at once, without looking for what would be lost", async () => {
    const leftovers = {
      uncommitted: ['src/a.ts'],
      commitsOnNoBranch: 1,
      unsent: [],
    };
    const {service, graphRunner, sessionService, worktreeService, tasks} =
      setup([task('t1')], [], columns, undefined, {sessions: busy, leftovers});

    expect(await service.approveTask('t1', {anyway: true})).toEqual({
      approved: true,
      leftovers: none,
    });

    expect(graphRunner.fire.mock.calls).toEqual([['t1', 'end', {item: null}]]);
    expect(sessionService.afterTurn).toHaveBeenCalled();
    expect(firstCall(graphRunner.fire)).toBeLessThan(
      firstCall(sessionService.afterTurn),
    );
    expect(firstCall(sessionService.afterTurn)).toBeLessThan(
      firstCall(worktreeService.removeAll),
    );
    expect(worktreeService.leftovers).not.toHaveBeenCalled();
    expect(tasks()[0]?.approvedAt).toEqual(now);
  });

  it('runs End again when approved plainly again after being told what would be lost', async () => {
    const leftovers = {
      uncommitted: ['src/a.ts'],
      commitsOnNoBranch: 0,
      unsent: [],
    };
    const {service, graphRunner} = setup([task('t1')], [], columns, undefined, {
      sessions: busy,
      leftovers,
    });

    await service.approveTask('t1');
    await service.approveTask('t1');

    expect(graphRunner.fire.mock.calls).toEqual([
      ['t1', 'end', {item: null}],
      ['t1', 'end', {item: null}],
    ]);
  });

  it('does nothing more for a task approved already, keeping when it was', async () => {
    const then = new Date(0);
    const {service, graphRunner, worktreeService, taskRepository} = setup([
      task('t1', {approvedAt: then}),
    ]);

    expect(await service.approveTask('t1')).toEqual({
      approved: true,
      leftovers: none,
    });
    expect(graphRunner.fire).not.toHaveBeenCalled();
    expect(worktreeService.leftovers).not.toHaveBeenCalled();
    expect(worktreeService.removeAll).not.toHaveBeenCalled();
    expect(taskRepository.updateTask).not.toHaveBeenCalled();
  });
});
