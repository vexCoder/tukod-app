import {join} from 'node:path';
import type {
  EnvRecord,
  EnvRepository,
  ProjectRecord,
  ProjectRepository,
} from '@tukod/infra-db';
import {beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {ProjectNotFoundError} from '../projects/project.errors';
import {EnvService} from './env.service';
import {
  EnvNotFoundError,
  NotAnEnvFileError,
  NotIgnoredError,
  VersionInUseError,
  VersionNameTakenError,
} from './files.errors';
import type {TaskFilesService} from './task-files.service';

const disk = vi.hoisted(() => new Map<string, string>());
vi.mock('node:fs/promises', () => ({
  readFile: (path: string) => {
    const text = disk.get(path);
    return text === undefined
      ? Promise.reject(new Error(`ENOENT: ${path}`))
      : Promise.resolve(text);
  },
}));

const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};
const repo = join('/work', 'app');
const FILES = [{path: '.env', text: 'DB=here'}];

/** `p1` has the envs Local and Staging, and .env and api/.env of its own. Git ignores all but `kept`. */
function setup({
  kept = [] as string[],
  tasks = [] as string[],
  own = ['.env', 'api/.env'],
} = {}) {
  const envs: EnvRecord[] = ['Local', 'Staging'].map(name => ({
    id: name.toLowerCase(),
    projectId: 'p1',
    name,
    files: FILES,
    ...stamped,
  }));
  const envRepository = {
    createEnv: vi
      .fn<EnvRepository['createEnv']>()
      .mockImplementation(env =>
        Promise.resolve({id: 'new', ...env, ...stamped}),
      ),
    getEnv: vi.fn<EnvRepository['getEnv']>(id =>
      Promise.resolve(envs.find(env => env.id === id) ?? null),
    ),
    listEnvsByProject: vi.fn<EnvRepository['listEnvsByProject']>(() =>
      Promise.resolve(envs),
    ),
    updateEnv: vi.fn<EnvRepository['updateEnv']>().mockResolvedValue(true),
    deleteEnv: vi.fn<EnvRepository['deleteEnv']>().mockResolvedValue(true),
  };
  const taskFilesService = {
    envChanged: vi.fn<TaskFilesService['envChanged']>().mockResolvedValue(),
    tasksWithEnv: vi
      .fn<TaskFilesService['tasksWithEnv']>()
      .mockResolvedValue(tasks),
  };
  const service = new EnvService({
    projectRepository: {
      getProject: (id: string) =>
        Promise.resolve(
          id === 'p1' || id === 'p2'
            ? ({id, path: repo} as ProjectRecord)
            : null,
        ),
    } as unknown as ProjectRepository,
    envRepository,
    git: {
      ignoredEnvFiles: () => Promise.resolve(own),
      isIgnored: (_, path) => Promise.resolve(!kept.includes(path)),
    },
    taskFilesService,
  });
  return {service, envRepository, taskFilesService};
}

beforeEach(() => {
  disk.clear();
  disk.set(join(repo, '.env'), 'DB=shared');
  disk.set(join(repo, 'api', '.env'), 'PORT=1');
});

const OWN = [
  {path: '.env', text: 'DB=shared'},
  {path: 'api/.env', text: 'PORT=1'},
];

it('lists envs without what is in them', async () => {
  const {service} = setup();
  expect(await service.listEnvs('p1')).toEqual([
    {id: 'local', projectId: 'p1', name: 'Local', ...stamped},
    {id: 'staging', projectId: 'p1', name: 'Staging', ...stamped},
  ]);
});

describe('readEnv', () => {
  it('reads Default from the project’s folder, and another as it is kept', async () => {
    const {service} = setup();
    expect(await service.readEnv('p1', null)).toEqual(OWN);
    expect(await service.readEnv('p1', 'local')).toEqual(FILES);
  });

  it('refuses another project’s, and a project that isn’t there', async () => {
    const {service} = setup();
    await expect(service.readEnv('p2', 'local')).rejects.toEqual(
      new EnvNotFoundError('local'),
    );
    await expect(service.readEnv('nope', null)).rejects.toEqual(
      new ProjectNotFoundError('nope'),
    );
  });
});

describe('addEnv', () => {
  it.each([
    ['nothing', {}, [{path: '.env', text: ''}]],
    ['the text given', {text: 'A=1'}, [{path: '.env', text: 'A=1'}]],
    ['a copy of Default', {copyOf: null}, OWN],
    ['a copy of another', {copyOf: 'local'}, FILES],
  ])('starts from %s', async (_, from, files) => {
    const {service, envRepository} = setup();
    const added = await service.addEnv('p1', {name: ' Docker ', ...from});
    expect(envRepository.createEnv.mock.calls).toEqual([
      [{projectId: 'p1', name: 'Docker', files}],
    ]);
    expect(added).toEqual({
      id: 'new',
      projectId: 'p1',
      name: 'Docker',
      ...stamped,
    });
  });

  it.each([
    [['web/.env', 'api/.env'], 'web/.env'],
    [['api/.env', '.env'], '.env'],
    [[], '.env'],
  ])('puts the text where the project has its own: %j', async (own, path) => {
    const {service, envRepository} = setup({own});
    await service.addEnv('p1', {name: 'Docker', text: 'A=1'});
    expect(envRepository.createEnv.mock.calls[0]?.[0].files).toEqual([
      {path, text: 'A=1'},
    ]);
  });

  it('refuses a name taken, and a .env git would keep, adding nothing', async () => {
    const {service, envRepository} = setup({kept: ['.env']});
    await expect(service.addEnv('p1', {name: 'LOCAL'})).rejects.toEqual(
      new VersionNameTakenError('Local'),
    );
    await expect(service.addEnv('p1', {name: 'Docker'})).rejects.toEqual(
      new NotIgnoredError('.env'),
    );
    expect(envRepository.createEnv).not.toHaveBeenCalled();
  });
});

it('renames one, to its own name in other letters too, but not to another’s', async () => {
  const {service, envRepository} = setup();
  await service.renameEnv('local', ' LOCAL ');
  expect(envRepository.updateEnv.mock.calls).toEqual([
    ['local', {name: 'LOCAL'}],
  ]);
  await expect(service.renameEnv('local', 'staging')).rejects.toEqual(
    new VersionNameTakenError('Staging'),
  );
  await expect(service.renameEnv('nope', 'A')).rejects.toEqual(
    new EnvNotFoundError('nope'),
  );
});

describe('saveEnv', () => {
  it('keeps the files, then has the tasks that have it get them, told what it had', async () => {
    const {service, envRepository, taskFilesService} = setup();
    const files = [{path: 'web/.env.local', text: 'A=1'}];

    await service.saveEnv('local', files);

    expect(envRepository.updateEnv.mock.calls).toEqual([['local', {files}]]);
    expect(taskFilesService.envChanged.mock.calls).toEqual([
      [expect.objectContaining({id: 'local', files}), ['.env']],
    ]);
  });

  it('refuses a file that isn’t a .env, saving nothing', async () => {
    const {service, envRepository, taskFilesService} = setup();
    await expect(
      service.saveEnv('local', [{path: 'src/a.ts', text: ''}]),
    ).rejects.toEqual(new NotAnEnvFileError('src/a.ts'));
    expect(envRepository.updateEnv).not.toHaveBeenCalled();
    expect(taskFilesService.envChanged).not.toHaveBeenCalled();
  });
});

describe('removeEnv', () => {
  it('removes one no task has', async () => {
    const {service, envRepository, taskFilesService} = setup();
    await service.removeEnv('local');
    expect(taskFilesService.tasksWithEnv).toHaveBeenCalledWith('p1', 'local');
    expect(envRepository.deleteEnv.mock.calls).toEqual([['local']]);
  });

  it('says which tasks have it, and keeps it', async () => {
    const {service, envRepository} = setup({tasks: ['TUK-1', 'TUK-4']});
    await expect(service.removeEnv('local')).rejects.toThrow(
      new VersionInUseError('Local', ['TUK-1', 'TUK-4']),
    );
    expect(new VersionInUseError('Local', ['TUK-1', 'TUK-4']).message).toBe(
      'TUK-1, TUK-4 have Local. Pick another there first.',
    );
    expect(envRepository.deleteEnv).not.toHaveBeenCalled();
  });
});
