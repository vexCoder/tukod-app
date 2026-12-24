import type {
  ColumnCategory,
  ColumnRecord,
  ProjectRecord,
  ProjectRepository,
  TaskRecord,
  TaskRepository,
} from '@tukod/infra-db';
import {FolderInUseError, type Git} from '@tukod/infra-git';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import type {BoardEvents} from '../boards/board-events';
import type {GraphRunner} from '../boards/graph-runner';
import type {Locks} from '../boards/locks';
import {EnvNotFoundError} from '../files/files.errors';
import type {TaskFilesService} from '../files/task-files.service';
import {ProjectNotFoundError} from '../projects/project.errors';
import type {SessionService} from '../sessions/session.service';
import type {WorkflowService} from '../workflows/workflow.service';
import {
  BlankTaskTitleError,
  NeedsItselfError,
  NoBaseBranchError,
  TaskNotFoundError,
} from './task.errors';
import {TaskService} from './task.service';
import type {TaskLinkService} from './task-link.service';
import type {WorktreeService} from './worktree.service';

const now = new Date(Date.UTC(2026, 10, 28, 12, 0));
const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};
const folder = '/data/worktrees/TUK/TUK-9';

const project: ProjectRecord = {
  id: 'p1',
  name: 'tukod',
  key: 'TUK',
  path: '/work/tukod',
  folders: [],
  baseBranch: 'dev',
  workflowId: 'wf1',
  ...stamped,
};

const column = (
  id: string,
  category: ColumnCategory,
  position: number,
): ColumnRecord => ({
  id,
  workflowId: 'wf1',
  name: id,
  position,
  category,
  color: 'gray',
  ...stamped,
});

/**
 * Two columns of each kind, so status can't follow from position alone. The
 * first one has started, so the first one that hasn't is second.
 */
const columns: ColumnRecord[] = [
  column('triage', 'started', 1),
  column('backlog', 'unstarted', 2),
  column('todo', 'unstarted', 3),
  column('review', 'started', 4),
  column('done', 'done', 5),
  column('shipped', 'done', 6),
];

const task = (id: string, changes: Partial<TaskRecord> = {}): TaskRecord => ({
  id,
  projectId: 'p1',
  number: Number(id.replace(/\D/g, '')) || 9,
  title: id,
  overview: '',
  scope: [],
  leftOut: '',
  type: 'feat',
  cancelledAt: null,
  worktreePath: null,
  archivedAt: null,
  cleaning: null,
  fromBranch: 'dev',
  columnId: 'backlog',
  lastAgentId: null,
  sendCounts: {},
  heldSends: [],
  envId: null,
  envBy: null,
  filePicks: [],
  ...stamped,
  ...changes,
});

/**
 * Mocks that answer the way the real ones do: `p1` is the only project, its
 * board has `board` for columns, and `stored` are the tasks saved. The repo
 * has `branches`. The worktree service makes a new task's folder at `folder`,
 * and removes folders without a word. The graph runner runs no chains, board
 * events are only noted, and the locks run work as it comes.
 */
function setup(
  stored: TaskRecord[] = [],
  {
    board = columns,
    branches = ['dev', 'main'],
  }: {board?: ColumnRecord[]; branches?: string[]} = {},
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
  const workflowService = {
    columnsOf: vi
      .fn<WorkflowService['columnsOf']>()
      .mockImplementation(id => Promise.resolve(id === 'p1' ? board : [])),
  };
  const worktreeService = {
    makeFolder: vi
      .fn<WorktreeService['makeFolder']>()
      .mockResolvedValue(folder),
    removeFolder: vi.fn<WorktreeService['removeFolder']>().mockResolvedValue(),
  };
  // As the real one: what is picked is `by`'s, and nothing is without a word.
  const taskFilesService = {
    picksFor: vi
      .fn<TaskFilesService['picksFor']>()
      .mockImplementation((_, {envId = null, files = []}, by) =>
        Promise.resolve({
          envId,
          envBy: envId === null ? null : by,
          filePicks: files.flatMap(({fileId, versionId}) =>
            versionId === null ? [] : [{fileId, versionId, by}],
          ),
        }),
      ),
  };
  const taskLinkService = {
    checkNeeds: vi.fn<TaskLinkService['checkNeeds']>().mockResolvedValue(),
    setNeeds: vi.fn<TaskLinkService['setNeeds']>().mockResolvedValue(),
  };
  const graphRunner = {
    fire: vi.fn<GraphRunner['fire']>().mockResolvedValue(),
    halt: vi.fn<GraphRunner['halt']>().mockResolvedValue(),
    endAgents: vi.fn<GraphRunner['endAgents']>().mockResolvedValue(),
    archived: vi.fn<GraphRunner['archived']>().mockResolvedValue(),
  };
  const sessionService = {checkHeld: vi.fn<SessionService['checkHeld']>()};
  const boardEvents = {changed: vi.fn<BoardEvents['changed']>()};
  const git = {
    listBranches: vi.fn<Git['listBranches']>().mockResolvedValue(branches),
  };
  const locks = {
    run: vi
      .fn<(key: string, work: () => Promise<unknown>) => Promise<unknown>>()
      .mockImplementation((_, work) => work()),
  };
  const sentFileService = {
    forgetFiles: vi
      .fn<(ownerId: string) => Promise<void>>()
      .mockResolvedValue(undefined),
  };
  const scratchService = {
    removeFolder: vi
      .fn<(taskKey: string) => Promise<void>>()
      .mockResolvedValue(undefined),
  };
  // TaskService only uses these methods, so only those are mocked.
  const service = new TaskService({
    projectRepository: projectRepository as unknown as ProjectRepository,
    taskRepository: taskRepository as unknown as TaskRepository,
    workflowService: workflowService as unknown as WorkflowService,
    worktreeService: worktreeService as unknown as WorktreeService,
    taskFilesService,
    taskLinkService,
    graphRunner: graphRunner as unknown as GraphRunner,
    sessionService,
    boardEvents: boardEvents as unknown as BoardEvents,
    git: git as unknown as Git,
    locks: locks as unknown as Locks,
    sentFileService,
    scratchService,
  });
  return {
    service,
    sentFileService,
    scratchService,
    taskLinkService,
    taskRepository,
    workflowService,
    worktreeService,
    taskFilesService,
    graphRunner,
    sessionService,
    boardEvents,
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

describe('what a task needs done first', () => {
  it('is saved for a new task, once it could be checked', async () => {
    const {service, taskRepository, taskLinkService} = setup([task('t1')]);

    const {id} = await service.createTask('p1', {
      type: 'feat',
      title: 'Sessions',
      needs: ['t1'],
    });

    expect(taskLinkService.checkNeeds).toHaveBeenCalledWith('p1', null, ['t1']);
    expect(taskLinkService.setNeeds).toHaveBeenCalledWith(id, ['t1']);

    taskLinkService.checkNeeds.mockRejectedValue(new TaskNotFoundError('t9'));
    await expect(
      service.createTask('p1', {type: 'feat', title: 'No', needs: ['t9']}),
    ).rejects.toStrictEqual(new TaskNotFoundError('t9'));
    expect(taskRepository.createTask).toHaveBeenCalledOnce();
  });

  it('replaces what it had, or refuses the whole change; without a word it stays', async () => {
    const {service, taskRepository, taskLinkService} = setup([task('t1')]);

    await service.updateTask('t1', {title: 'New'});
    expect(taskLinkService.setNeeds).not.toHaveBeenCalled();
    await service.updateTask('t1', {needs: []});
    expect(taskLinkService.setNeeds).toHaveBeenCalledWith('t1', []);

    taskRepository.updateTask.mockClear();
    taskLinkService.setNeeds.mockRejectedValue(new NeedsItselfError());
    await expect(
      service.updateTask('t1', {title: 'Newer', needs: ['t1']}),
    ).rejects.toStrictEqual(new NeedsItselfError());
    expect(taskRepository.updateTask).not.toHaveBeenCalled();
  });
});

describe('createTask', () => {
  it("saves the title, overview and what it leaves out trimmed, its scope, and its type, in the board's first column that hasn't started", async () => {
    const {service, taskRepository, workflowService} = setup();

    const created = await service.createTask('p1', {
      type: 'chore',
      title: ' Sessions ',
      overview: ' Talk to the agent ',
      scope: [
        {scope: ' api ', module: 'auth/', changes: 'Sessions', impact: 'low'},
      ],
      leftOut: ' No UI ',
    });

    expect(taskRepository.createTask).toHaveBeenCalledWith({
      projectId: 'p1',
      title: 'Sessions',
      overview: 'Talk to the agent',
      scope: [
        {
          number: 1,
          scope: 'api',
          module: 'auth/',
          changes: 'Sessions',
          impact: 'low',
          notes: '',
        },
      ],
      leftOut: 'No UI',
      type: 'chore',
      fromBranch: 'dev',
      columnId: 'backlog',
      envId: null,
      envBy: null,
      filePicks: [],
    });
    expect(workflowService.columnsOf).toHaveBeenCalledWith('p1');
    expect(created).toEqual({
      ...task('t-new', {
        title: 'Sessions',
        overview: 'Talk to the agent',
        scope: [
          {
            number: 1,
            scope: 'api',
            module: 'auth/',
            changes: 'Sessions',
            impact: 'low',
            notes: '',
          },
        ],
        leftOut: 'No UI',
        type: 'chore',
        worktreePath: folder,
        createdAt: now,
        updatedAt: now,
      }),
      key: 'TUK-9',
      status: 'planning',
    });
  });

  it("goes in the board's first column when every one has started", async () => {
    const {service, tasks} = setup([], {
      board: [column('doing', 'started', 1), column('done', 'done', 2)],
    });

    await service.createTask('p1', {type: 'feat', title: 'Sessions'});

    expect(tasks()[0]?.columnId).toBe('doing');
  });

  it('is in no column while its project has no workflow', async () => {
    const {service, tasks} = setup([], {board: []});

    const created = await service.createTask('p1', {
      type: 'feat',
      title: 'Sessions',
    });

    expect(tasks()[0]?.columnId).toBeNull();
    expect(created.status).toBe('planning');
  });

  it("makes its folder from the project's usual branch, and saves where it is", async () => {
    const {service, git, worktreeService, taskRepository, tasks} = setup();

    const created = await service.createTask('p1', {
      type: 'feat',
      title: 'Sessions',
    });

    expect(git.listBranches).toHaveBeenCalledWith('/work/tukod');
    expect(worktreeService.makeFolder.mock.calls).toEqual([
      [
        project,
        task('t-new', {title: 'Sessions', createdAt: now, updatedAt: now}),
        'dev',
      ],
    ]);
    expect(taskRepository.updateTask).toHaveBeenCalledWith(created.id, {
      worktreePath: folder,
    });
    expect(tasks()[0]?.worktreePath).toBe(folder);
  });

  it('makes its folder from the branch it is given, as the agent says, and keeps which it was', async () => {
    const {service, worktreeService, tasks} = setup([], {
      branches: ['dev', 'k8s-dev-deploy'],
    });

    await service.createTask('p1', {
      type: 'feat',
      title: 'Sessions',
      from: ' k8s-dev-deploy ',
    });

    expect(worktreeService.makeFolder.mock.calls.map(c => c[2])).toEqual([
      'k8s-dev-deploy',
    ]);
    expect(tasks()[0]?.fromBranch).toBe('k8s-dev-deploy');
  });

  it("starts from the project's usual branch when the one it is given is blank", async () => {
    const {service, tasks} = setup();

    await service.createTask('p1', {type: 'feat', title: 'x', from: ' '});

    expect(tasks()[0]?.fromBranch).toBe('dev');
  });

  it('tells the board and runs the On task created chains once its folder is there, and gives the task as they left it', async () => {
    const {service, graphRunner, boardEvents, taskRepository} = setup();
    graphRunner.fire.mockImplementation(async id => {
      await taskRepository.updateTask(id, {columnId: 'review'});
    });

    const created = await service.createTask('p1', {
      type: 'feat',
      title: 'Sessions',
    });

    expect(boardEvents.changed.mock.calls).toEqual([['t-new']]);
    expect(graphRunner.fire.mock.calls).toEqual([
      ['t-new', 'task_created', {}],
    ]);
    // The first update is where its folder is.
    expect(firstCall(taskRepository.updateTask)).toBeLessThan(
      firstCall(boardEvents.changed),
    );
    expect(firstCall(boardEvents.changed)).toBeLessThan(
      firstCall(graphRunner.fire),
    );
    expect(created).toMatchObject({
      columnId: 'review',
      status: 'in_progress',
      worktreePath: folder,
    });
  });

  it('keeps the env and versions it is to have, and who picked them, before its folder is made', async () => {
    const {service, taskRepository, taskFilesService, worktreeService} =
      setup();
    const picks = {envId: 'e1', files: [{fileId: 'f1', versionId: 'v1'}]};

    await service.createTask(
      'p1',
      {type: 'feat', title: 'Sessions', ...picks},
      {kind: 'chat'},
    );

    expect(taskFilesService.picksFor).toHaveBeenCalledWith(
      'p1',
      expect.objectContaining(picks),
      {kind: 'chat'},
    );
    const kept = {
      envId: 'e1',
      envBy: {kind: 'chat'},
      filePicks: [{fileId: 'f1', versionId: 'v1', by: {kind: 'chat'}}],
    };
    expect(taskRepository.createTask).toHaveBeenCalledWith(
      expect.objectContaining(kept),
    );
    expect(worktreeService.makeFolder.mock.calls[0]?.[1]).toMatchObject(kept);
  });

  it('makes nothing when an env it is to have isn’t the project’s', async () => {
    const {service, taskRepository, taskFilesService, worktreeService} =
      setup();
    const refused = new EnvNotFoundError('other');
    taskFilesService.picksFor.mockRejectedValue(refused);

    await expect(
      service.createTask('p1', {type: 'feat', title: 'A', envId: 'other'}),
    ).rejects.toBe(refused);
    expect(taskRepository.createTask).not.toHaveBeenCalled();
    expect(worktreeService.makeFolder).not.toHaveBeenCalled();
  });

  it('refuses a branch to start from that isn’t there, making nothing', async () => {
    const {service, worktreeService, taskRepository} = setup();

    await expect(
      service.createTask('p1', {type: 'feat', title: 'Sessions', from: 'nope'}),
    ).rejects.toStrictEqual(new NoBaseBranchError('nope'));
    expect(taskRepository.createTask).not.toHaveBeenCalled();
    expect(worktreeService.makeFolder).not.toHaveBeenCalled();
  });

  it("refuses a project whose base branch isn't there, making nothing", async () => {
    const {service, worktreeService, taskRepository} = setup([], {
      branches: ['main'],
    });

    await expect(
      service.createTask('p1', {type: 'feat', title: 'Sessions'}),
    ).rejects.toStrictEqual(new NoBaseBranchError('dev'));
    expect(taskRepository.createTask).not.toHaveBeenCalled();
    expect(worktreeService.makeFolder).not.toHaveBeenCalled();
  });

  it("doesn't keep the task when its folder can't be made, and says why", async () => {
    const {
      service,
      worktreeService,
      graphRunner,
      boardEvents,
      taskRepository,
      tasks,
    } = setup();
    const refused = new Error(
      "fatal: '/data/worktrees/TUK/TUK-9' already exists",
    );
    worktreeService.makeFolder.mockRejectedValue(refused);

    await expect(
      service.createTask('p1', {type: 'feat', title: 'Sessions'}),
    ).rejects.toBe(refused);
    expect(taskRepository.deleteTask).toHaveBeenCalledWith('t-new');
    expect(tasks()).toEqual([]);
    expect(graphRunner.fire).not.toHaveBeenCalled();
    expect(boardEvents.changed).not.toHaveBeenCalled();
  });

  it('leaves an overview and scope not given empty', async () => {
    const {service, taskRepository} = setup();

    await service.createTask('p1', {type: 'feat', title: 'Sessions'});

    expect(taskRepository.createTask).toHaveBeenCalledWith({
      projectId: 'p1',
      title: 'Sessions',
      overview: '',
      scope: [],
      leftOut: '',
      type: 'feat',
      fromBranch: 'dev',
      columnId: 'backlog',
      envId: null,
      envBy: null,
      filePicks: [],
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
});

describe('status', () => {
  const statusIn = async (
    columnId: string | null,
    changes: Partial<TaskRecord> = {},
  ) => {
    const {service} = setup([task('t1', {columnId, ...changes})]);
    return (await service.getTask('t1'))?.status;
  };

  it("is planning in a column that hasn't started, whichever", async () => {
    expect(await statusIn('backlog')).toBe('planning');
    expect(await statusIn('todo')).toBe('planning');
  });

  it('is in progress in a started column, whichever', async () => {
    expect(await statusIn('triage')).toBe('in_progress');
    expect(await statusIn('review')).toBe('in_progress');
  });

  it('is done in a done column, whichever', async () => {
    expect(await statusIn('done')).toBe('done');
    expect(await statusIn('shipped')).toBe('done');
  });

  it('is planning in no column, or in one the board no longer has', async () => {
    expect(await statusIn(null)).toBe('planning');
    expect(await statusIn('gone')).toBe('planning');
  });

  it('is archived once it was, wherever it is, and dropped or not', async () => {
    expect(await statusIn('done', {archivedAt: now})).toBe('archived');
    expect(await statusIn('todo', {archivedAt: now})).toBe('archived');
    expect(await statusIn('todo', {archivedAt: now, cancelledAt: now})).toBe(
      'archived',
    );
  });

  it('is cancelled once dropped, wherever it is', async () => {
    expect(await statusIn('todo', {cancelledAt: now})).toBe('cancelled');
    expect(await statusIn('done', {cancelledAt: now})).toBe('cancelled');
  });
});

describe('getTask and listTasks', () => {
  it('gives a task with its key and status, or null when there is none', async () => {
    const {service, workflowService} = setup([
      task('t1', {columnId: 'review'}),
    ]);

    expect(await service.getTask('t1')).toEqual({
      ...task('t1', {columnId: 'review'}),
      key: 'TUK-1',
      status: 'in_progress',
    });
    expect(workflowService.columnsOf).toHaveBeenCalledWith('p1');
    expect(await service.getTask('nope')).toBeNull();
  });

  it("lists a project's tasks, each with its own status", async () => {
    const {service} = setup([
      task('t1', {columnId: 'done'}),
      task('t2'),
      task('elsewhere', {projectId: 'p2'}),
    ]);

    expect((await service.listTasks('p1')).map(t => [t.key, t.status])).toEqual(
      [
        ['TUK-1', 'done'],
        ['TUK-2', 'planning'],
      ],
    );
  });

  it("finds a task by its key, only in the project's own key", async () => {
    const {service} = setup([task('t1', {columnId: 'review'}), task('t2')]);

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

  it('lists nothing, without reading the board, for a project with no tasks', async () => {
    const {service, workflowService} = setup();

    expect(await service.listTasks('p1')).toEqual([]);
    expect(workflowService.columnsOf).not.toHaveBeenCalled();
  });
});

describe('updateTask', () => {
  it('changes only what is given, trimmed, its scope’s rows keeping their numbers, and tells the board', async () => {
    const {service, taskRepository, boardEvents} = setup([
      task('t1', {
        scope: [
          {
            number: 3,
            scope: 'api',
            module: 'auth/',
            changes: 'w',
            impact: 'low',
            notes: '',
          },
        ],
      }),
    ]);

    await service.updateTask('t1', {overview: ' Talk to any agent '});
    await service.updateTask('t1', {
      title: ' Agents ',
      scope: [
        {scope: 'api', module: ' auth/ ', changes: 'x', impact: 'low'},
        {
          scope: 'web',
          module: 'db/',
          changes: 'y',
          impact: 'high',
          notes: ' z ',
        },
      ],
      leftOut: ' No UI ',
      type: 'fix',
    });

    expect(taskRepository.updateTask.mock.calls).toEqual([
      ['t1', {overview: 'Talk to any agent'}],
      [
        't1',
        {
          title: 'Agents',
          scope: [
            {
              number: 4,
              scope: 'web',
              module: 'db/',
              changes: 'y',
              impact: 'high',
              notes: 'z',
            },
            {
              number: 3,
              scope: 'api',
              module: 'auth/',
              changes: 'x',
              impact: 'low',
              notes: '',
            },
          ],
          leftOut: 'No UI',
          type: 'fix',
        },
      ],
    ]);
    expect(boardEvents.changed.mock.calls).toEqual([['t1'], ['t1']]);
  });

  it('refuses a blank title, or a task that does not exist, telling no one', async () => {
    const {service, taskRepository, boardEvents} = setup([task('t1')]);

    await expect(service.updateTask('t1', {title: ' '})).rejects.toStrictEqual(
      new BlankTaskTitleError(),
    );
    expect(taskRepository.updateTask).not.toHaveBeenCalled();
    await expect(
      service.updateTask('nope', {title: 'x'}),
    ).rejects.toStrictEqual(new TaskNotFoundError('nope'));
    expect(boardEvents.changed).not.toHaveBeenCalled();
  });
});

describe('cancel, restore and remove', () => {
  it('cancels a task now, and keeps when it was first cancelled', async () => {
    const {service, tasks, taskRepository, boardEvents} = setup([task('t1')]);

    await service.cancelTask('t1');
    vi.setSystemTime(new Date(now.getTime() + 60_000));
    await service.cancelTask('t1');

    expect(tasks()[0]?.cancelledAt).toEqual(now);
    expect(taskRepository.updateTask).toHaveBeenCalledOnce();
    expect(boardEvents.changed.mock.calls).toEqual([['t1']]);
  });

  it('stops its agents before it is cancelled, keeping its folder', async () => {
    const {service, graphRunner, worktreeService, taskRepository, tasks} =
      setup([task('t1', {worktreePath: '/wt/TUK-1'}), task('t2')]);

    await service.cancelTask('t1');

    expect(graphRunner.halt.mock.calls).toEqual([['t1']]);
    expect(firstCall(graphRunner.halt)).toBeLessThan(
      firstCall(taskRepository.updateTask),
    );
    expect(worktreeService.removeFolder).not.toHaveBeenCalled();
    expect(tasks()[0]?.worktreePath).toBe('/wt/TUK-1');
  });

  it('leaves a task that is archived, or on its way off the board, as it is', async () => {
    const {service, graphRunner, taskRepository, boardEvents} = setup([
      task('t1', {archivedAt: new Date(0)}),
      task('t2', {cleaning: {kind: 'delete', error: null}}),
      task('t3', {archivedAt: new Date(0), cancelledAt: new Date(0)}),
    ]);

    await service.cancelTask('t1');
    await service.cancelTask('t2');
    await service.restoreTask('t3');

    expect(graphRunner.halt).not.toHaveBeenCalled();
    expect(taskRepository.updateTask).not.toHaveBeenCalled();
    expect(boardEvents.changed).not.toHaveBeenCalled();
  });

  it('lets go what waited for its questions once it is cancelled, archived or deleted', async () => {
    const {service, taskRepository, sessionService} = setup([
      task('t1'),
      task('t2'),
      task('t3'),
    ]);

    await service.cancelTask('t1');
    expect(firstCall(taskRepository.updateTask)).toBeLessThan(
      firstCall(sessionService.checkHeld),
    );
    await service.archiveTask('t2');
    await service.deleteTask('t3');

    expect(sessionService.checkHeld.mock.calls).toEqual([[], [], []]);
  });

  it("restores a cancelled task to the board's first column", async () => {
    const {service, tasks, boardEvents} = setup([
      task('t1', {cancelledAt: now, columnId: 'review'}),
    ]);

    await service.restoreTask('t1');

    expect(tasks()[0]).toMatchObject({cancelledAt: null, columnId: 'backlog'});
    expect(boardEvents.changed.mock.calls).toEqual([['t1']]);
  });

  it("leaves a task that isn't cancelled where it is when asked to restore it", async () => {
    const {service, tasks, taskRepository} = setup([
      task('t1', {columnId: 'review'}),
    ]);

    await service.restoreTask('t1');

    expect(taskRepository.updateTask).not.toHaveBeenCalled();
    expect(tasks()[0]?.columnId).toBe('review');
  });

  it('refuses a task that does not exist, stopping and removing nothing', async () => {
    const {service, worktreeService, graphRunner} = setup();

    for (const call of [
      service.cancelTask('nope'),
      service.restoreTask('nope'),
      service.archiveTask('nope'),
      service.deleteTask('nope'),
    ]) {
      await expect(call).rejects.toStrictEqual(new TaskNotFoundError('nope'));
    }
    expect(graphRunner.halt).not.toHaveBeenCalled();
    expect(graphRunner.endAgents).not.toHaveBeenCalled();
    expect(worktreeService.removeFolder).not.toHaveBeenCalled();
  });
});

describe('archiving and deleting', () => {
  it('archives a task: its agents end, then its folder goes, keeping its snapshots, then it is archived', async () => {
    const {
      service,
      tasks,
      worktreeService,
      graphRunner,
      taskRepository,
      boardEvents,
      locks,
    } = setup([task('t1', {columnId: 'review'}), task('t2')]);

    await service.archiveTask('t1');

    expect(graphRunner.endAgents.mock.calls).toEqual([['t1']]);
    expect(worktreeService.removeFolder.mock.calls).toEqual([
      ['t1', {forget: false}],
    ]);
    expect(graphRunner.archived.mock.calls).toEqual([['t1']]);
    expect(taskRepository.updateTask.mock.calls).toEqual([
      ['t1', {cleaning: {kind: 'archive', error: null}}],
      ['t1', {archivedAt: now, cleaning: null}],
    ]);
    const order = [
      firstCall(taskRepository.updateTask),
      firstCall(boardEvents.changed),
      firstCall(graphRunner.endAgents),
      firstCall(worktreeService.removeFolder),
      firstCall(graphRunner.archived),
      taskRepository.updateTask.mock.invocationCallOrder[1],
    ];
    expect(order).toEqual([...order].sort((a = 0, b = 0) => a - b));
    expect(boardEvents.changed.mock.calls).toEqual([['t1'], ['t1']]);
    expect(tasks().map(t => t.archivedAt)).toEqual([now, null]);
    expect(await service.getTask('t1')).toMatchObject({
      status: 'archived',
      columnId: 'review',
    });
    expect(locks.run).toHaveBeenCalledWith('clean:t1', expect.any(Function));
  });

  it('deletes a task: its agents end, then its folder and snapshots go, then its scratch folder and the files sent to it, then the task', async () => {
    const {
      service,
      tasks,
      worktreeService,
      graphRunner,
      taskRepository,
      boardEvents,
      locks,
      sentFileService,
      scratchService,
    } = setup([task('t1'), task('t2')]);

    await service.deleteTask('t1');

    expect(tasks().map(t => t.id)).toEqual(['t2']);
    expect(taskRepository.updateTask.mock.calls).toEqual([
      ['t1', {cleaning: {kind: 'delete', error: null}}],
    ]);
    expect(worktreeService.removeFolder.mock.calls).toEqual([
      ['t1', {forget: true}],
    ]);
    expect(scratchService.removeFolder.mock.calls).toEqual([['TUK-1']]);
    expect(sentFileService.forgetFiles.mock.calls).toEqual([['t1']]);
    const order = [
      firstCall(graphRunner.endAgents),
      firstCall(worktreeService.removeFolder),
      firstCall(scratchService.removeFolder),
      firstCall(sentFileService.forgetFiles),
      firstCall(taskRepository.deleteTask),
      boardEvents.changed.mock.invocationCallOrder[1],
    ];
    expect(order).toEqual([...order].sort((a = 0, b = 0) => a - b));
    expect(boardEvents.changed.mock.calls).toEqual([['t1'], ['t1']]);
    expect(graphRunner.archived).not.toHaveBeenCalled();
    expect(locks.run).toHaveBeenCalledWith('clean:t1', expect.any(Function));
  });

  it("keeps a task whose folder can't be removed, with why, and does it all the next time", async () => {
    const {service, tasks, worktreeService, boardEvents} = setup([
      task('t1'),
      task('t2'),
    ]);
    const refused = new Error('Permission denied');
    worktreeService.removeFolder.mockRejectedValueOnce(refused);
    const inUse = new FolderInUseError('/wt/TUK-2');
    worktreeService.removeFolder.mockRejectedValueOnce(inUse);

    await expect(service.archiveTask('t1')).rejects.toBe(refused);
    await expect(service.deleteTask('t2')).rejects.toBe(inUse);

    expect(tasks()).toMatchObject([
      {
        archivedAt: null,
        cleaning: {kind: 'archive', error: 'Permission denied'},
      },
      {
        cleaning: {
          kind: 'delete',
          error:
            'A program is still using its folder, /wt/TUK-2. It may be a server an agent left running there.',
        },
      },
    ]);
    expect(boardEvents.changed.mock.calls).toEqual([
      ['t1'],
      ['t1'],
      ['t2'],
      ['t2'],
    ]);

    await service.archiveTask('t1');
    await service.deleteTask('t2');
    expect(tasks()).toMatchObject([
      {id: 't1', archivedAt: now, cleaning: null},
    ]);
  });

  it('leaves an archived task as it is when asked to archive it, and can delete it', async () => {
    const {service, tasks, taskRepository, graphRunner} = setup([
      task('t1', {archivedAt: new Date(0), worktreePath: null}),
    ]);

    await service.archiveTask('t1');
    expect(graphRunner.endAgents).not.toHaveBeenCalled();
    expect(taskRepository.updateTask).not.toHaveBeenCalled();

    await service.deleteTask('t1');
    expect(tasks()).toEqual([]);
  });
});
