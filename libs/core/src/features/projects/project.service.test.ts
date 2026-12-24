import {resolve} from 'node:path';
import type {
  FactRecord,
  ProjectRecord,
  ProjectRepository,
  LabelRecord,
} from '@tukod/infra-db';
import type {Git} from '@tukod/infra-git';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {
  AlreadyAGitRepoError,
  BlankProjectNameError,
  InvalidProjectKeyError,
  NotAGitRepoError,
  ProjectAlreadyAddedError,
  ProjectKeyTakenError,
  ProjectNotFoundError,
  UnknownBaseBranchError,
} from './project.errors';
import type {FactService} from './fact.service';
import type {CodeCommentService} from '../tasks/code-comment.service';
import type {TaskLinkService} from '../tasks/task-link.service';
import {ProjectService} from './project.service';
import type {LabelService} from './label.service';
import type {BoardEvents} from '../boards/board-events';
import type {BoardService} from '../boards/board.service';
import type {WorkflowEvents} from '../workflows/workflow-events';
import type {ProjectEvents} from './project-events';
import {chatInstructions, homeChatInstructions} from '../prompts/built-in';
import {workflowTools} from '../workflows/workflow.tools';
import type {
  GoalService,
  MilestoneService,
  QuestionService,
  TaskService,
  TestCaseService,
  WorkItemService,
} from '../tasks';
import type {EnvService} from '../files/env.service';
import type {ProjectFileService} from '../files/project-file.service';
import type {TaskFilesService} from '../files/task-files.service';
import type {SessionService} from '../sessions/session.service';
import type {WorkflowService} from '../workflows/workflow.service';

const now = new Date(Date.UTC(2026, 10, 28, 10, 0));

/** Mocks that answer the way the real git, repository and services do. */
function setup(facts: FactRecord[] = [], labels: LabelRecord[] = []) {
  const git = {
    getRepoRoot: vi.fn<Git['getRepoRoot']>().mockResolvedValue(null),
    listBranches: vi.fn<Git['listBranches']>().mockResolvedValue([]),
    // Like the real one: the branch the repo is on, or null off any branch.
    currentBranch: vi.fn<Git['currentBranch']>().mockResolvedValue(null),
    createRepo: vi
      .fn<Git['createRepo']>()
      .mockImplementation(folder => Promise.resolve(resolve(folder))),
  };
  const projectRepository = {
    createProject: vi
      .fn<ProjectRepository['createProject']>()
      // Like the real one, it stamps the project when it was made.
      .mockImplementation(project =>
        Promise.resolve({
          id: 'p1',
          ...project,
          folders: project.folders ?? [],
          workflowId: project.workflowId ?? null,
          createdAt: new Date(),
          updatedAt: new Date(),
        }),
      ),
    getProject: vi
      .fn<ProjectRepository['getProject']>()
      .mockResolvedValue(null),
    getProjectByPath: vi
      .fn<ProjectRepository['getProjectByPath']>()
      .mockResolvedValue(null),
    // No project has a key until a test says so.
    getProjectByKey: vi
      .fn<ProjectRepository['getProjectByKey']>()
      .mockResolvedValue(null),
    listProjects: vi
      .fn<ProjectRepository['listProjects']>()
      .mockResolvedValue([]),
    updateProject: vi
      .fn<ProjectRepository['updateProject']>()
      .mockResolvedValue(true),
    deleteProject: vi
      .fn<ProjectRepository['deleteProject']>()
      .mockResolvedValue(true),
  };
  const factService = {
    listFacts: vi.fn<FactService['listFacts']>().mockResolvedValue(facts),
  };
  const labelService = {
    listLabels: vi.fn<LabelService['listLabels']>().mockResolvedValue(labels),
  };
  // No project has tasks until a test says so.
  const taskService = {
    listTasks: vi.fn<TaskService['listTasks']>().mockResolvedValue([]),
    deleteTask: vi.fn<TaskService['deleteTask']>().mockResolvedValue(),
  };
  // No project has chats until a test says so.
  const sessionService = {
    listProjectSessions: vi
      .fn<SessionService['listProjectSessions']>()
      .mockResolvedValue([]),
    removeProjectSession: vi
      .fn<SessionService['removeProjectSession']>()
      .mockResolvedValue(),
  };
  // Like the real one: the first workflow, null when there is none.
  const workflowService = {
    workflowForNewProject: vi
      .fn<WorkflowService['workflowForNewProject']>()
      .mockResolvedValue({
        id: 'wf1',
        name: 'Default',
        createdAt: now,
        updatedAt: now,
      }),
  };
  // ProjectService only uses these methods, so only those are mocked.
  const service = new ProjectService({
    git: git as unknown as Git,
    projectRepository: projectRepository as unknown as ProjectRepository,
    factService: factService as unknown as FactService,
    labelService: labelService as unknown as LabelService,
    taskService: taskService as unknown as TaskService,
    sessionService: sessionService as unknown as SessionService,
    // Only the session's task tools use these, and nothing here runs them.
    questionService: {} as QuestionService,
    milestoneService: {} as MilestoneService,
    goalService: {} as GoalService,
    workItemService: {} as WorkItemService,
    workflowService: workflowService as unknown as WorkflowService,
    testCaseService: {} as TestCaseService,
    taskLinkService: {} as TaskLinkService,
    codeCommentService: {} as CodeCommentService,
    boardService: {} as BoardService,
    taskFilesService: {} as TaskFilesService,
    envService: {} as EnvService,
    projectFileService: {} as ProjectFileService,
    workflowEvents: {} as WorkflowEvents,
    projectEvents: {} as ProjectEvents,
    boardEvents: {} as BoardEvents,
    homeDir: '/home/tukod',
  });

  /** Makes git see a repo at `root`, with these branches. */
  const repoAt = (root: string, branches: string[], on?: string) => {
    git.getRepoRoot.mockResolvedValue(root);
    git.listBranches.mockResolvedValue(branches);
    git.currentBranch.mockResolvedValue(on ?? null);
  };

  return {
    git,
    projectRepository,
    factService,
    taskService,
    sessionService,
    workflowService,
    service,
    repoAt,
  };
}

const linkhq: ProjectRecord = {
  id: 'p0',
  name: 'linkhq',
  key: 'LIN',
  path: '/work/linkhq',
  folders: [],
  baseBranch: 'dev',
  workflowId: null,
  createdAt: now,
  updatedAt: now,
};

beforeEach(() => {
  vi.useFakeTimers({toFake: ['Date']});
  vi.setSystemTime(now);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('inspect', () => {
  it("gives the folder's repo and the branches of that repo", async () => {
    const {git, service, repoAt} = setup();
    repoAt('/work/linkhq', ['dev', 'main']);

    expect(await service.inspectFolder('/work/linkhq/src')).toEqual({
      root: '/work/linkhq',
      branches: ['dev', 'main'],
    });
    expect(git.getRepoRoot).toHaveBeenCalledWith('/work/linkhq/src');
    expect(git.listBranches).toHaveBeenCalledWith('/work/linkhq');
  });

  it('refuses a folder in no repo', async () => {
    const {git, service} = setup();

    await expect(service.inspectFolder('/work')).rejects.toStrictEqual(
      new NotAGitRepoError('/work'),
    );
    expect(git.listBranches).not.toHaveBeenCalled();
  });
});

describe('add', () => {
  it("saves the other folders it is given, as full paths, in order, leaving out blanks, repeats and the repo's own", async () => {
    const {projectRepository, service, repoAt} = setup();
    repoAt('/work/linkhq', ['dev']);

    const project = await service.addProject({
      folder: '/work/linkhq',
      baseBranch: 'dev',
      folders: [' /work/docs ', '', '/work/linkhq', 'shared', '/work/docs'],
    });

    const folders = [resolve('/work/docs'), resolve('shared')];
    expect(projectRepository.createProject).toHaveBeenCalledWith(
      expect.objectContaining({folders}),
    );
    expect(project.folders).toEqual(folders);
  });

  it("saves the repo's top folder, named after it, on the base branch", async () => {
    const {projectRepository, service, repoAt} = setup();
    repoAt('/work/linkhq', ['dev', 'main']);

    const project = await service.addProject({
      folder: '/work/linkhq/src',
      baseBranch: 'dev',
    });

    const saved = {
      name: 'linkhq',
      key: 'LIN',
      path: '/work/linkhq',
      folders: [],
      baseBranch: 'dev',
      workflowId: 'wf1',
    };
    expect(projectRepository.createProject).toHaveBeenCalledWith(saved);
    expect(project).toEqual({
      id: 'p1',
      ...saved,
      createdAt: now,
      updatedAt: now,
    });
  });

  it('runs on no workflow when there is none', async () => {
    const {projectRepository, workflowService, service, repoAt} = setup();
    repoAt('/work/linkhq', ['dev']);
    workflowService.workflowForNewProject.mockResolvedValue(null);

    await service.addProject({folder: '/work/linkhq', baseBranch: 'dev'});

    expect(projectRepository.createProject).toHaveBeenCalledWith(
      expect.objectContaining({workflowId: null}),
    );
  });

  it('saves the name it is given, trimmed', async () => {
    const {projectRepository, service, repoAt} = setup();
    repoAt('/work/hq-be', ['dev']);

    await service.addProject({
      folder: '/work/hq-be',
      baseBranch: 'dev',
      name: '  LinkHQ backend ',
    });

    expect(projectRepository.createProject).toHaveBeenCalledWith(
      expect.objectContaining({name: 'LinkHQ backend'}),
    );
  });

  it('refuses a blank name and saves nothing', async () => {
    const {projectRepository, service, repoAt} = setup();
    repoAt('/work/linkhq', ['dev']);

    await expect(
      service.addProject({
        folder: '/work/linkhq',
        baseBranch: 'dev',
        name: ' \t',
      }),
    ).rejects.toStrictEqual(new BlankProjectNameError());
    expect(projectRepository.createProject).not.toHaveBeenCalled();
  });

  it('keeps the branch the repo is on when it is given none, for tasks the agent starts nowhere else', async () => {
    const {git, projectRepository, service, repoAt} = setup();
    repoAt('/work/linkhq', ['dev', 'k8s-dev-deploy', 'main'], 'k8s-dev-deploy');

    await service.addProject({folder: '/work/linkhq'});

    expect(git.currentBranch).toHaveBeenCalledWith('/work/linkhq');
    expect(projectRepository.createProject).toHaveBeenCalledWith(
      expect.objectContaining({baseBranch: 'k8s-dev-deploy'}),
    );
  });

  it('keeps the repo’s first branch when it is on none', async () => {
    const {projectRepository, service, repoAt} = setup();
    repoAt('/work/linkhq', ['dev', 'main']);

    await service.addProject({folder: '/work/linkhq'});

    expect(projectRepository.createProject).toHaveBeenCalledWith(
      expect.objectContaining({baseBranch: 'dev'}),
    );
  });

  it('refuses a base branch the repo does not have, and saves nothing', async () => {
    const {projectRepository, service, repoAt} = setup();
    repoAt('/work/linkhq', ['main']);

    await expect(
      service.addProject({folder: '/work/linkhq', baseBranch: 'dev'}),
    ).rejects.toStrictEqual(new UnknownBaseBranchError('/work/linkhq', 'dev'));
    expect(projectRepository.createProject).not.toHaveBeenCalled();
  });

  it('takes the key it is given, trimmed', async () => {
    const {projectRepository, service, repoAt} = setup();
    repoAt('/work/linkhq', ['dev']);

    await service.addProject({
      folder: '/work/linkhq',
      baseBranch: 'dev',
      key: ' LHQ2 ',
    });

    expect(projectRepository.createProject).toHaveBeenCalledWith(
      expect.objectContaining({key: 'LHQ2'}),
    );
  });

  it('makes a key from the name, with a number when another project has it', async () => {
    const {projectRepository, service, repoAt} = setup();
    repoAt('/work/linkhq', ['dev']);
    projectRepository.getProjectByKey.mockImplementation(key =>
      Promise.resolve(['LIN', 'LIN2'].includes(key) ? linkhq : null),
    );

    await service.addProject({folder: '/work/linkhq', baseBranch: 'dev'});

    expect(projectRepository.createProject).toHaveBeenCalledWith(
      expect.objectContaining({key: 'LIN3'}),
    );
  });

  it('makes a key from letters and digits, starting with a letter', async () => {
    const keyFor = async (name: string) => {
      const {projectRepository, service, repoAt} = setup();
      repoAt('/work/repo', ['dev']);
      await service.addProject({folder: '/work/repo', baseBranch: 'dev', name});
      return projectRepository.createProject.mock.calls[0]?.[0].key;
    };

    expect(await keyFor('tukod')).toBe('TUK');
    expect(await keyFor('3d-printer')).toBe('DPR');
    expect(await keyFor('io')).toBe('IO');
    expect(await keyFor('2024')).toBe('P');
  });

  it("refuses a key that isn't one, or that another project has, and saves nothing", async () => {
    const {projectRepository, service, repoAt} = setup();
    repoAt('/work/linkhq', ['dev']);
    projectRepository.getProjectByKey.mockImplementation(key =>
      Promise.resolve(key === 'LIN' ? linkhq : null),
    );
    const add = (key: string) =>
      service.addProject({folder: '/work/linkhq', baseBranch: 'dev', key});

    for (const key of ['lin', '1AB', 'A-B', 'ABCDEFGHIJK', '']) {
      await expect(add(key)).rejects.toStrictEqual(
        new InvalidProjectKeyError(key),
      );
    }
    await expect(add('LIN')).rejects.toStrictEqual(
      new ProjectKeyTakenError('LIN'),
    );
    expect(projectRepository.createProject).not.toHaveBeenCalled();
  });

  it('refuses a repo that is already a project, and saves nothing', async () => {
    const {projectRepository, service, repoAt} = setup();
    repoAt('/work/linkhq', ['dev']);
    projectRepository.getProjectByPath.mockResolvedValue(linkhq);

    await expect(
      service.addProject({folder: '/work/linkhq/src', baseBranch: 'dev'}),
    ).rejects.toStrictEqual(new ProjectAlreadyAddedError('/work/linkhq'));
    expect(projectRepository.getProjectByPath).toHaveBeenCalledWith(
      '/work/linkhq',
    );
    expect(projectRepository.createProject).not.toHaveBeenCalled();
  });
});

describe('create', () => {
  it('starts a repo in the folder on the base branch and saves it', async () => {
    const {git, projectRepository, service} = setup();
    const folder = resolve('/work/pixel-tool');

    const project = await service.createProject({
      folder: '/work/pixel-tool',
      baseBranch: 'dev',
    });

    expect(git.createRepo).toHaveBeenCalledWith(folder, 'dev');
    expect(project).toEqual({
      id: 'p1',
      name: 'pixel-tool',
      key: 'PIX',
      path: folder,
      folders: [],
      baseBranch: 'dev',
      workflowId: 'wf1',
      createdAt: now,
      updatedAt: now,
    });
    expect(projectRepository.createProject).toHaveBeenCalledWith({
      name: 'pixel-tool',
      key: 'PIX',
      path: folder,
      folders: [],
      baseBranch: 'dev',
      workflowId: 'wf1',
    });
  });

  it('starts a repo on git’s own default branch when given none, and keeps it', async () => {
    const {git, projectRepository, service} = setup();
    const folder = resolve('/work/pixel-tool');
    git.currentBranch.mockResolvedValue('main');

    await service.createProject({folder: '/work/pixel-tool'});

    expect(git.createRepo).toHaveBeenCalledWith(folder, undefined);
    expect(git.currentBranch).toHaveBeenCalledWith(folder);
    expect(projectRepository.createProject).toHaveBeenCalledWith(
      expect.objectContaining({baseBranch: 'main'}),
    );
  });

  it('saves the other folders it is given, cleaned the same way', async () => {
    const {projectRepository, service} = setup();

    await service.createProject({
      folder: '/work/pixel-tool',
      baseBranch: 'dev',
      folders: ['/work/pixel-tool', '/work/art', '/work/art'],
    });

    expect(projectRepository.createProject).toHaveBeenCalledWith(
      expect.objectContaining({folders: [resolve('/work/art')]}),
    );
  });

  it('refuses a key another project has before making the repo', async () => {
    const {git, projectRepository, service} = setup();
    projectRepository.getProjectByKey.mockResolvedValue(linkhq);

    await expect(
      service.createProject({
        folder: '/work/pixel-tool',
        baseBranch: 'dev',
        key: 'LIN',
      }),
    ).rejects.toStrictEqual(new ProjectKeyTakenError('LIN'));
    expect(git.createRepo).not.toHaveBeenCalled();
  });

  it('refuses a blank name before touching git', async () => {
    const {git, projectRepository, service} = setup();

    await expect(
      service.createProject({
        folder: '/work/pixel-tool',
        baseBranch: 'dev',
        name: '',
      }),
    ).rejects.toStrictEqual(new BlankProjectNameError());
    expect(git.getRepoRoot).not.toHaveBeenCalled();
    expect(git.createRepo).not.toHaveBeenCalled();
    expect(projectRepository.createProject).not.toHaveBeenCalled();
  });

  it('refuses a folder that is already in a repo, and starts nothing', async () => {
    const {git, projectRepository, service, repoAt} = setup();
    repoAt('/work/linkhq', ['dev']);

    await expect(
      service.createProject({folder: '/work/linkhq/new', baseBranch: 'dev'}),
    ).rejects.toStrictEqual(
      new AlreadyAGitRepoError(resolve('/work/linkhq/new')),
    );
    expect(git.createRepo).not.toHaveBeenCalled();
    expect(projectRepository.createProject).not.toHaveBeenCalled();
  });
});

describe('updateProject', () => {
  it('saves a new name, trimmed, and leaves the folders', async () => {
    const {projectRepository, service} = setup();
    projectRepository.getProject.mockResolvedValue(tukod);

    await service.updateProject('p1', {name: ' LinkHQ '});

    expect(projectRepository.updateProject).toHaveBeenCalledWith('p1', {
      name: 'LinkHQ',
    });
  });

  it("replaces the other folders, as full paths, in order, leaving out blanks, repeats and the project's own", async () => {
    const {projectRepository, service} = setup();
    projectRepository.getProject.mockResolvedValue(tukod);

    await service.updateProject('p1', {
      folders: [
        ' W:\\work\\docs ',
        '',
        'W:\\work\\tukod',
        'W:\\work\\api',
        'W:\\work\\docs',
        'shared',
      ],
    });

    expect(projectRepository.updateProject).toHaveBeenCalledWith('p1', {
      folders: [
        resolve('W:\\work\\docs'),
        resolve('W:\\work\\api'),
        resolve('shared'),
      ],
    });
  });

  it('changes the name and the folders at once, and clears the folders with none', async () => {
    const {projectRepository, service} = setup();
    projectRepository.getProject.mockResolvedValue({
      ...tukod,
      folders: ['W:\\work\\docs'],
    });

    await service.updateProject('p1', {name: 'Tukod', folders: []});

    expect(projectRepository.updateProject).toHaveBeenCalledWith('p1', {
      name: 'Tukod',
      folders: [],
    });
  });

  it('refuses a blank name, or a project that does not exist, and saves nothing', async () => {
    const {projectRepository, service} = setup();

    await expect(
      service.updateProject('p1', {name: '  '}),
    ).rejects.toStrictEqual(new BlankProjectNameError());
    await expect(
      service.updateProject('nope', {folders: ['/x']}),
    ).rejects.toStrictEqual(new ProjectNotFoundError('nope'));
    expect(projectRepository.updateProject).not.toHaveBeenCalled();
  });
});

describe('remove', () => {
  const task = (id: string) =>
    ({id, projectId: 'p1', key: id}) as Awaited<
      ReturnType<TaskService['listTasks']>
    >[number];

  it('stops and removes its chats, then each of its tasks, then the project', async () => {
    const {projectRepository, taskService, sessionService, service} = setup();
    projectRepository.getProject.mockResolvedValue(tukod);
    taskService.listTasks.mockResolvedValue([task('t1'), task('t2')]);
    sessionService.listProjectSessions.mockResolvedValue([
      {id: 'c1'},
      {id: 'c2'},
    ] as Awaited<ReturnType<SessionService['listProjectSessions']>>);

    await service.removeProject('p1');

    expect(sessionService.listProjectSessions).toHaveBeenCalledWith('p1');
    expect(sessionService.removeProjectSession.mock.calls).toEqual([
      ['c1'],
      ['c2'],
    ]);
    expect(
      Math.max(...sessionService.removeProjectSession.mock.invocationCallOrder),
    ).toBeLessThan(
      Math.min(...taskService.deleteTask.mock.invocationCallOrder),
    );
    expect(taskService.listTasks).toHaveBeenCalledWith('p1');
    expect(taskService.deleteTask.mock.calls).toEqual([['t1'], ['t2']]);
    expect(projectRepository.deleteProject).toHaveBeenCalledWith('p1');
    expect(
      taskService.deleteTask.mock.invocationCallOrder.every(
        at =>
          at <
          (projectRepository.deleteProject.mock.invocationCallOrder[0] ?? 0),
      ),
    ).toBe(true);
  });

  it("stays when one of its tasks can't be removed, and says why", async () => {
    const {projectRepository, taskService, service} = setup();
    projectRepository.getProject.mockResolvedValue(tukod);
    taskService.listTasks.mockResolvedValue([task('t1'), task('t2')]);
    const refused = new Error('error: failed to delete: Permission denied');
    taskService.deleteTask.mockRejectedValueOnce(refused);

    await expect(service.removeProject('p1')).rejects.toBe(refused);
    expect(taskService.deleteTask.mock.calls).toEqual([['t1']]);
    expect(projectRepository.deleteProject).not.toHaveBeenCalled();
  });

  it('refuses a project that does not exist, touching nothing', async () => {
    const {projectRepository, taskService, sessionService, service} = setup();

    await expect(service.removeProject('nope')).rejects.toStrictEqual(
      new ProjectNotFoundError('nope'),
    );
    expect(sessionService.removeProjectSession).not.toHaveBeenCalled();
    expect(taskService.listTasks).not.toHaveBeenCalled();
    expect(projectRepository.deleteProject).not.toHaveBeenCalled();
  });
});

const tukod: ProjectRecord = {
  id: 'p1',
  name: 'tukod',
  key: 'TUK',
  path: 'W:\\work\\tukod',
  folders: [],
  baseBranch: 'dev',
  workflowId: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
};

let position = 0;
const fact = (
  key: string,
  label: string,
  value: string,
  labelIds: string[] = [],
): FactRecord => ({
  id: `f${++position}`,
  projectId: 'p1',
  key,
  label,
  value,
  labelIds,
  position,
  createdAt: new Date(0),
  updatedAt: new Date(0),
});

const tukodFacts: FactRecord[] = [
  fact('summary', 'Summary', 'Wraps agents'),
  fact('rule.no-xero', 'Never call Xero', 'It is production', ['t1']),
  fact('glance.language', 'Language', 'TypeScript'),
  fact('folder.infra-db', 'libs/infra-db/', 'the database', ['t1']),
  fact('rule.no-tests-in-git', 'Keep tests out of git', ''),
  fact('glance.platform', 'Platform', 'Electron'),
  fact('folder.ui', 'ui/', 'the UI', ['gone']),
];

const tukodLabels: LabelRecord[] = [
  {
    id: 't1',
    projectId: 'p1',
    name: 'db',
    createdAt: new Date(0),
    updatedAt: new Date(0),
  },
];

describe('describeProject', () => {
  it('lists rules first, then the other facts by section, then labels, leaving out labels that are gone', async () => {
    const {service, projectRepository, factService} = setup(
      tukodFacts,
      tukodLabels,
    );
    projectRepository.getProject.mockResolvedValue(tukod);

    expect(await service.describeProject('p1')).toBe(
      [
        '# Project: tukod',
        'Folder: W:\\work\\tukod',
        "Tasks start from the branch the project's rules name, given to create_task; without one, from dev.",
        '',
        '## Rules',
        'Every agent working on this project must follow these.',
        '- Never call Xero: It is production [db] (key: rule.no-xero)',
        '- Keep tests out of git (key: rule.no-tests-in-git)',
        '',
        '## Facts',
        '### summary',
        '- Summary: Wraps agents (key: summary)',
        '### glance',
        '- Language: TypeScript (key: glance.language)',
        '- Platform: Electron (key: glance.platform)',
        '### folder',
        '- libs/infra-db/: the database [db] (key: folder.infra-db)',
        '- ui/: the UI (key: folder.ui)',
        '',
        '## Labels',
        'db',
      ].join('\n'),
    );
    expect(factService.listFacts).toHaveBeenCalledWith('p1');
  });

  it('says when there is nothing yet', async () => {
    const {service, projectRepository} = setup();
    projectRepository.getProject.mockResolvedValue(tukod);

    expect(await service.describeProject('p1')).toBe(
      [
        '# Project: tukod',
        'Folder: W:\\work\\tukod',
        "Tasks start from the branch the project's rules name, given to create_task; without one, from dev.",
        '',
        '## Rules',
        'None yet.',
        '',
        '## Facts',
        'None yet.',
        '',
        '## Labels',
        'None yet.',
      ].join('\n'),
    );
  });

  it('refuses a project that does not exist', async () => {
    const {service} = setup();

    await expect(service.describeProject('nope')).rejects.toStrictEqual(
      new ProjectNotFoundError('nope'),
    );
    await expect(service.describeProjectParts('nope')).rejects.toStrictEqual(
      new ProjectNotFoundError('nope'),
    );
  });

  it('gives the project and its rules apart, for the blocks an agent is told, and each rule on its own by its key', async () => {
    const {service, projectRepository} = setup(tukodFacts, tukodLabels);
    projectRepository.getProject.mockResolvedValue(tukod);

    expect(await service.describeProjectParts('p1')).toEqual({
      project: [
        '# Project: tukod',
        'Folder: W:\\work\\tukod',
        "Tasks start from the branch the project's rules name, given to create_task; without one, from dev.",
        '',
        '## Facts',
        '### summary',
        '- Summary: Wraps agents (key: summary)',
        '### glance',
        '- Language: TypeScript (key: glance.language)',
        '- Platform: Electron (key: glance.platform)',
        '### folder',
        '- libs/infra-db/: the database [db] (key: folder.infra-db)',
        '- ui/: the UI (key: folder.ui)',
        '',
        '## Labels',
        'db',
      ].join('\n'),
      rules: [
        '# Rules of tukod',
        'Every agent working on this project must follow these.',
        '- Never call Xero: It is production [db] (key: rule.no-xero)',
        '- Keep tests out of git (key: rule.no-tests-in-git)',
      ].join('\n'),
      eachRule: {
        'rule.no-xero': 'The rule Never call Xero: It is production',
        'rule.no-tests-in-git': 'The rule Keep tests out of git',
      },
    });
    const bare = setup();
    bare.projectRepository.getProject.mockResolvedValue(tukod);
    expect(await bare.service.describeProjectParts('p1')).toMatchObject({
      rules: '# Rules of tukod\nNone yet.',
      eachRule: {},
    });
  });
});

describe('sessionOptions', () => {
  it("runs in the project's folder, told what tukod tells every chat first and its details last", async () => {
    const {service, projectRepository} = setup(tukodFacts, tukodLabels);
    projectRepository.getProject.mockResolvedValue(tukod);

    const options = await service.sessionOptions('p1');

    expect(options.cwd).toBe('W:\\work\\tukod');
    expect(options.systemPrompt?.mode).toBe('append');
    const text = options.systemPrompt?.text ?? '';
    expect(text.startsWith(`${chatInstructions('tukod')}\n`)).toBe(true);
    expect(text.endsWith(await service.describeProject('p1'))).toBe(true);
  });

  it('answers nothing for the person: the agent runs in the mode they pick', async () => {
    const {service, projectRepository} = setup();
    projectRepository.getProject.mockResolvedValue(tukod);

    const options = await service.sessionOptions('p1');

    expect(options).not.toHaveProperty('canUseTool');
  });

  it('may also work in its other folders, and is told them', async () => {
    const {service, projectRepository} = setup();
    const folders = ['W:\\work\\docs', 'W:\\work\\api'];
    projectRepository.getProject.mockResolvedValue({...tukod, folders});

    const options = await service.sessionOptions('p1');

    expect(options.cwd).toBe('W:\\work\\tukod');
    expect(options.additionalDirectories).toEqual(folders);
    expect(options.systemPrompt?.text).toContain(
      'Folder: W:\\work\\tukod\nOther folders: W:\\work\\docs, W:\\work\\api\n',
    );
  });

  it("gives the project's tools", async () => {
    const {service, projectRepository} = setup();
    projectRepository.getProject.mockResolvedValue(tukod);

    expect(
      (await service.sessionOptions('p1')).tools?.map(t => t.name),
    ).toEqual([
      'get_project_details',
      'set_fact',
      'remove_fact',
      'add_label',
      'rename_label',
      'remove_label',
      'add_env',
      'read_env',
      'update_env',
      'remove_env',
      'add_file',
      'remove_file',
      'add_file_version',
      'update_file_version',
      'remove_file_version',
      'list_tasks',
      'get_task',
      'list_comments',
      'create_task',
      'update_task',
      'list_envs',
      'ask_question',
      'answer_question',
      'change_question',
      'remove_question',
      'add_milestone',
      'update_milestone',
      'add_goal',
      'update_goal',
      'add_work_item',
      'update_work_item',
      'remove_work_item',
      'add_test_case',
      'update_test_case',
      'remove_test_case',
      'get_board',
      'move_task',
      'archive_task',
      'request_changes',
      'comment_on_task',
      'list_workflows',
      'get_workflow',
      'list_node_types',
      'create_workflow',
      'duplicate_workflow',
      'rename_workflow',
      'remove_workflow',
      'add_column',
      'update_column',
      'remove_column',
      'add_named_agent',
      'update_named_agent',
      'remove_named_agent',
      'add_node',
      'update_node',
      'remove_node',
      'add_wire',
      'remove_wire',
    ]);
  });

  it("runs a chat with no project in tukod's own folder, with only the workflow tools", async () => {
    const {service, projectRepository} = setup();

    const options = await service.sessionOptions(null);

    expect(options.cwd).toBe('/home/tukod');
    expect(options.additionalDirectories).toBeUndefined();
    expect(options.systemPrompt).toEqual({
      mode: 'append',
      text: homeChatInstructions(),
    });
    expect(options.tools?.map(t => t.name)).toEqual(
      workflowTools({
        workflowService: {} as WorkflowService,
        workflowEvents: {} as WorkflowEvents,
      }).map(t => t.name),
    );
    expect(options.tools?.map(t => t.name)).not.toContain('get_board');
    expect(projectRepository.getProject).not.toHaveBeenCalled();
  });

  it('refuses a project that does not exist', async () => {
    const {service} = setup();

    await expect(service.sessionOptions('nope')).rejects.toStrictEqual(
      new ProjectNotFoundError('nope'),
    );
  });
});
