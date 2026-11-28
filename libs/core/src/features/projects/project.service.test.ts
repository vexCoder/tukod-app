import {resolve} from 'node:path';
import type {ProjectRecord, ProjectRepository} from '@tukod/infra-db';
import type {Git} from '@tukod/infra-git';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {
  AlreadyAGitRepoError,
  BlankProjectNameError,
  NotAGitRepoError,
  ProjectAlreadyAddedError,
  ProjectNotFoundError,
  UnknownBaseBranchError,
} from './project.errors';
import {ProjectService} from './project.service';

const now = new Date(Date.UTC(2026, 10, 28, 10, 0));

/** Mocks that answer the way the real git and repository do. */
function setup() {
  const git = {
    getRepoRoot: vi.fn<Git['getRepoRoot']>().mockResolvedValue(null),
    listBranches: vi.fn<Git['listBranches']>().mockResolvedValue([]),
    createRepo: vi
      .fn<Git['createRepo']>()
      .mockImplementation(folder => Promise.resolve(resolve(folder))),
  };
  const projectRepository = {
    createProject: vi
      .fn<ProjectRepository['createProject']>()
      .mockImplementation(project =>
        Promise.resolve({id: 'p1', ...project, facts: []}),
      ),
    getProject: vi
      .fn<ProjectRepository['getProject']>()
      .mockResolvedValue(null),
    getProjectByPath: vi
      .fn<ProjectRepository['getProjectByPath']>()
      .mockResolvedValue(null),
    listProjects: vi
      .fn<ProjectRepository['listProjects']>()
      .mockResolvedValue([]),
    updateProject: vi
      .fn<ProjectRepository['updateProject']>()
      .mockResolvedValue(true),
    updateFacts: vi
      .fn<ProjectRepository['updateFacts']>()
      .mockResolvedValue(true),
    deleteProject: vi
      .fn<ProjectRepository['deleteProject']>()
      .mockResolvedValue(true),
  };
  // ProjectService only uses the project methods, so only those are mocked.
  const service = new ProjectService({
    git,
    projectRepository: projectRepository as unknown as ProjectRepository,
  });

  /** Makes git see a repo at `root`, with these branches. */
  const repoAt = (root: string, branches: string[]) => {
    git.getRepoRoot.mockResolvedValue(root);
    git.listBranches.mockResolvedValue(branches);
  };

  return {git, projectRepository, service, repoAt};
}

const linkhq: ProjectRecord = {
  id: 'p0',
  name: 'linkhq',
  path: '/work/linkhq',
  baseBranch: 'dev',
  facts: [],
  createdAt: now,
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
  it("saves the repo's top folder, named after it, on the base branch", async () => {
    const {projectRepository, service, repoAt} = setup();
    repoAt('/work/linkhq', ['dev', 'main']);

    const project = await service.addProject({
      folder: '/work/linkhq/src',
      baseBranch: 'dev',
    });

    const saved = {
      name: 'linkhq',
      path: '/work/linkhq',
      baseBranch: 'dev',
      createdAt: now,
    };
    expect(projectRepository.createProject).toHaveBeenCalledWith(saved);
    expect(project).toEqual({id: 'p1', ...saved, facts: []});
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

  it('refuses a base branch the repo does not have, and saves nothing', async () => {
    const {projectRepository, service, repoAt} = setup();
    repoAt('/work/linkhq', ['main']);

    await expect(
      service.addProject({folder: '/work/linkhq', baseBranch: 'dev'}),
    ).rejects.toStrictEqual(new UnknownBaseBranchError('/work/linkhq', 'dev'));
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
      path: folder,
      baseBranch: 'dev',
      facts: [],
      createdAt: now,
    });
    expect(projectRepository.createProject).toHaveBeenCalledOnce();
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

describe('rename', () => {
  it('saves the new name, trimmed', async () => {
    const {projectRepository, service} = setup();

    await service.renameProject('p0', ' LinkHQ ');

    expect(projectRepository.updateProject).toHaveBeenCalledWith('p0', {
      name: 'LinkHQ',
    });
  });

  it('refuses a blank name and saves nothing', async () => {
    const {projectRepository, service} = setup();

    await expect(service.renameProject('p0', '  ')).rejects.toStrictEqual(
      new BlankProjectNameError(),
    );
    expect(projectRepository.updateProject).not.toHaveBeenCalled();
  });

  it('refuses a project that does not exist', async () => {
    const {projectRepository, service} = setup();
    projectRepository.updateProject.mockResolvedValue(false);

    await expect(service.renameProject('nope', 'LinkHQ')).rejects.toStrictEqual(
      new ProjectNotFoundError('nope'),
    );
  });
});

describe('remove', () => {
  it('removes the project from the repository', async () => {
    const {projectRepository, service} = setup();

    await service.removeProject('p0');

    expect(projectRepository.deleteProject).toHaveBeenCalledWith('p0');
  });

  it('refuses a project that does not exist', async () => {
    const {projectRepository, service} = setup();
    projectRepository.deleteProject.mockResolvedValue(false);

    await expect(service.removeProject('nope')).rejects.toStrictEqual(
      new ProjectNotFoundError('nope'),
    );
  });
});
