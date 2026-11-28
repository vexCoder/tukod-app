import {resolve} from 'node:path';
import type {ToolCall} from '@tukod/infra-agent';
import type {
  FactRecord,
  ProjectRecord,
  ProjectRepository,
  TagRecord,
} from '@tukod/infra-db';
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
import type {FactService} from './fact.service';
import {ProjectService} from './project.service';
import type {TagService} from './tag.service';

const now = new Date(Date.UTC(2026, 10, 28, 10, 0));

/** Mocks that answer the way the real git, repository and services do. */
function setup(facts: FactRecord[] = [], tags: TagRecord[] = []) {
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
      .mockImplementation(project => Promise.resolve({id: 'p1', ...project})),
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
    deleteProject: vi
      .fn<ProjectRepository['deleteProject']>()
      .mockResolvedValue(true),
  };
  const factService = {
    listFacts: vi.fn<FactService['listFacts']>().mockResolvedValue(facts),
  };
  const tagService = {
    listTags: vi.fn<TagService['listTags']>().mockResolvedValue(tags),
  };
  // ProjectService only uses these methods, so only those are mocked.
  const service = new ProjectService({
    git,
    projectRepository: projectRepository as unknown as ProjectRepository,
    factService: factService as unknown as FactService,
    tagService: tagService as unknown as TagService,
  });

  /** Makes git see a repo at `root`, with these branches. */
  const repoAt = (root: string, branches: string[]) => {
    git.getRepoRoot.mockResolvedValue(root);
    git.listBranches.mockResolvedValue(branches);
  };

  return {git, projectRepository, factService, service, repoAt};
}

const linkhq: ProjectRecord = {
  id: 'p0',
  name: 'linkhq',
  path: '/work/linkhq',
  baseBranch: 'dev',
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
    expect(project).toEqual({id: 'p1', ...saved});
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

const tukod: ProjectRecord = {
  id: 'p1',
  name: 'tukod',
  path: 'W:\\work\\tukod',
  baseBranch: 'dev',
  createdAt: new Date(0),
};

let position = 0;
const fact = (
  key: string,
  label: string,
  value: string,
  tagIds: string[] = [],
): FactRecord => ({
  id: `f${++position}`,
  projectId: 'p1',
  key,
  label,
  value,
  tagIds,
  position,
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

const tukodTags: TagRecord[] = [{id: 't1', projectId: 'p1', name: 'db'}];

describe('describeProject', () => {
  it('lists rules first, then the other facts by section, then tags, leaving out tags that are gone', async () => {
    const {service, projectRepository, factService} = setup(
      tukodFacts,
      tukodTags,
    );
    projectRepository.getProject.mockResolvedValue(tukod);

    expect(await service.describeProject('p1')).toBe(
      [
        '# Project: tukod',
        'Folder: W:\\work\\tukod',
        'Work starts from the branch: dev',
        '',
        '## Rules',
        'Every agent working on this project must follow these.',
        '- Never call Xero Why: It is production [db] (key: rule.no-xero)',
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
        '## Tags',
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
        'Work starts from the branch: dev',
        '',
        '## Rules',
        'None yet.',
        '',
        '## Facts',
        'None yet.',
        '',
        '## Tags',
        'None yet.',
      ].join('\n'),
    );
  });

  it('refuses a project that does not exist', async () => {
    const {service} = setup();

    await expect(service.describeProject('nope')).rejects.toStrictEqual(
      new ProjectNotFoundError('nope'),
    );
  });
});

describe('sessionOptions', () => {
  it("runs in the project's folder, told its details after what it may do", async () => {
    const {service, projectRepository} = setup(tukodFacts, tukodTags);
    projectRepository.getProject.mockResolvedValue(tukod);

    const options = await service.sessionOptions('p1');

    expect(options.cwd).toBe('W:\\work\\tukod');
    expect(options.systemPrompt?.mode).toBe('append');
    const text = options.systemPrompt?.text ?? '';
    expect(
      text.startsWith('You are the project assistant in tukod for "tukod".'),
    ).toBe(true);
    expect(text).toContain("you can't change it");
    expect(text.endsWith(await service.describeProject('p1'))).toBe(true);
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
      'add_tag',
      'rename_tag',
      'remove_tag',
    ]);
  });

  it('lets the agent read, and refuses anything that changes things', async () => {
    const {service, projectRepository} = setup();
    projectRepository.getProject.mockResolvedValue(tukod);
    const {canUseTool} = await service.sessionOptions('p1');
    const ask = (kind: string) =>
      canUseTool?.({toolCall: {kind} as unknown as ToolCall});

    for (const kind of ['read', 'search', 'think', 'fetch']) {
      expect(ask(kind)).toBe('allow');
    }
    for (const kind of [
      'edit',
      'delete',
      'move',
      'execute',
      'switch_mode',
      'other',
    ]) {
      expect(ask(kind)).toBe('reject');
    }
  });

  it('refuses a project that does not exist', async () => {
    const {service} = setup();

    await expect(service.sessionOptions('nope')).rejects.toStrictEqual(
      new ProjectNotFoundError('nope'),
    );
  });
});
