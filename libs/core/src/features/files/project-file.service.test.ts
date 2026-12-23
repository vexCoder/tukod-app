import {join} from 'node:path';
import type {
  FileVersionRecord,
  FileVersionRepository,
  ProjectFileRecord,
  ProjectFileRepository,
  ProjectRecord,
  ProjectRepository,
} from '@tukod/infra-db';
import {beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {
  EnvFileError,
  FileTooLargeError,
  FileVersionNotFoundError,
  NoFileThereError,
  NotIgnoredError,
  ProjectFileTakenError,
  VersionInUseError,
  VersionNameTakenError,
} from './files.errors';
import {ProjectFileService} from './project-file.service';
import type {TaskFilesService} from './task-files.service';

/** The disk by full path: what is in a file, or a folder. */
const disk = vi.hoisted(() => new Map<string, Uint8Array | 'folder'>());
vi.mock('node:fs/promises', () => ({
  stat: (path: string) => {
    const found = disk.get(path);
    if (found === undefined)
      return Promise.reject(new Error(`ENOENT: ${path}`));
    return Promise.resolve({
      isFile: () => found !== 'folder',
      isDirectory: () => found === 'folder',
      size: found === 'folder' ? 0 : found.byteLength,
    });
  },
  readFile: (path: string) => Promise.resolve(disk.get(path)),
}));

const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};
const repo = join('/work', 'app');
const bytes = (text: string) => new Uint8Array(Buffer.from(text));
const file = (id: string, path: string): ProjectFileRecord => ({
  id,
  projectId: 'p1',
  path,
  ...stamped,
});

/** `p1` has key.json, with the version Test, and cert.pem with none. */
function setup({kept = [] as string[], tasks = [] as string[]} = {}) {
  const files = [file('key', 'key.json'), file('cert', 'cert.pem')];
  const versions: FileVersionRecord[] = [
    {
      id: 'test',
      fileId: 'key',
      name: 'Test',
      content: bytes('test'),
      ...stamped,
    },
  ];
  const projectFileRepository = {
    createFile: vi
      .fn<ProjectFileRepository['createFile']>()
      .mockImplementation(({path}) => Promise.resolve(file('new', path))),
    getFile: vi.fn<ProjectFileRepository['getFile']>(id =>
      Promise.resolve(files.find(f => f.id === id) ?? null),
    ),
    listFilesByProject: vi.fn<ProjectFileRepository['listFilesByProject']>(() =>
      Promise.resolve(files),
    ),
    deleteFile: vi
      .fn<ProjectFileRepository['deleteFile']>()
      .mockResolvedValue(true),
  };
  const fileVersionRepository = {
    createVersion: vi
      .fn<FileVersionRepository['createVersion']>()
      .mockImplementation(version =>
        Promise.resolve({id: 'v-new', ...version, ...stamped}),
      ),
    getVersion: vi.fn<FileVersionRepository['getVersion']>(id =>
      Promise.resolve(versions.find(v => v.id === id) ?? null),
    ),
    listVersionsByFile: vi.fn<FileVersionRepository['listVersionsByFile']>(
      fileId =>
        Promise.resolve(
          versions
            .filter(v => v.fileId === fileId)
            .map(({content, ...version}) => ({
              ...version,
              size: content.byteLength,
            })),
        ),
    ),
    updateVersion: vi
      .fn<FileVersionRepository['updateVersion']>()
      .mockResolvedValue(true),
    deleteVersion: vi
      .fn<FileVersionRepository['deleteVersion']>()
      .mockResolvedValue(true),
  };
  const taskFilesService = {
    versionChanged: vi
      .fn<TaskFilesService['versionChanged']>()
      .mockResolvedValue(),
    tasksWithVersion: vi
      .fn<TaskFilesService['tasksWithVersion']>()
      .mockResolvedValue(tasks),
  };
  const service = new ProjectFileService({
    projectRepository: {
      getProject: () =>
        Promise.resolve({id: 'p1', path: repo} as ProjectRecord),
    } as unknown as ProjectRepository,
    projectFileRepository,
    fileVersionRepository,
    git: {isIgnored: (_, path) => Promise.resolve(!kept.includes(path))},
    taskFilesService,
  });
  return {
    service,
    projectFileRepository,
    fileVersionRepository,
    taskFilesService,
  };
}

const TEST = {id: 'test', fileId: 'key', name: 'Test', size: 4, ...stamped};

beforeEach(() => {
  disk.clear();
  disk.set(join(repo, 'key.json'), bytes('real'));
});

it('lists files with their versions, and whether the project has its own', async () => {
  const {service} = setup();
  expect(await service.listFiles('p1')).toEqual([
    {...file('key', 'key.json'), inProject: true, versions: [TEST]},
    {...file('cert', 'cert.pem'), inProject: false, versions: []},
  ]);
});

describe('addFile', () => {
  it('keeps its path from the project’s folder', async () => {
    const {service, projectFileRepository} = setup();
    const added = await service.addFile('p1', join(repo, 'a', 'b.key'));
    expect(projectFileRepository.createFile.mock.calls).toEqual([
      [{projectId: 'p1', path: 'a/b.key'}],
    ]);
    expect(added).toEqual({
      ...file('new', 'a/b.key'),
      inProject: false,
      versions: [],
    });
  });

  it.each([
    ['one that is there', 'key.json', new ProjectFileTakenError('key.json')],
    ['a .env file', 'web/.env', new EnvFileError('web/.env')],
    ['a folder', 'certs', new NoFileThereError('certs')],
    ['one git keeps', 'kept.json', new NotIgnoredError('kept.json')],
  ])('refuses %s', async (_, path, error) => {
    const {service, projectFileRepository} = setup({kept: ['kept.json']});
    disk.set(join(repo, 'certs'), 'folder');
    await expect(service.addFile('p1', path)).rejects.toEqual(error);
    expect(projectFileRepository.createFile).not.toHaveBeenCalled();
  });
});

describe('addVersion', () => {
  it.each([
    ['Default', {copyOf: null}, 'real'],
    ['another version', {copyOf: 'test'}, 'test'],
    ['a file uploaded', {upload: '/home/mine.json'}, 'mine'],
  ])('has in it what is in %s', async (_, source, text) => {
    const {service, fileVersionRepository} = setup();
    disk.set('/home/mine.json', bytes('mine'));

    const added = await service.addVersion('key', ' Mine ', source);

    expect(fileVersionRepository.createVersion.mock.calls).toEqual([
      [{fileId: 'key', name: 'Mine', content: bytes(text)}],
    ]);
    expect(added).toEqual({
      id: 'v-new',
      fileId: 'key',
      name: 'Mine',
      size: 4,
      ...stamped,
    });
  });

  it('refuses a name taken, another file’s version, Default with no file, and one too large', async () => {
    const {service, fileVersionRepository} = setup();
    disk.set('/most.bin', new Uint8Array(10 * 1024 * 1024));
    disk.set('/large.bin', new Uint8Array(10 * 1024 * 1024 + 1));
    await expect(
      service.addVersion('key', 'test', {copyOf: null}),
    ).rejects.toEqual(new VersionNameTakenError('Test'));
    await expect(
      service.addVersion('cert', 'A', {copyOf: 'test'}),
    ).rejects.toEqual(new FileVersionNotFoundError('test'));
    await expect(
      service.addVersion('cert', 'A', {copyOf: null}),
    ).rejects.toEqual(new NoFileThereError(join(repo, 'cert.pem')));
    await expect(
      service.addVersion('key', 'A', {upload: '/large.bin'}),
    ).rejects.toEqual(new FileTooLargeError('/large.bin'));
    expect(fileVersionRepository.createVersion).not.toHaveBeenCalled();

    await service.addVersion('key', 'A', {upload: '/most.bin'});
    expect(fileVersionRepository.createVersion).toHaveBeenCalledTimes(1);
  });
});

it('saves a version’s text or an upload, then has the tasks that have it get it', async () => {
  const {service, fileVersionRepository, taskFilesService} = setup();
  disk.set('/home/mine.json', bytes('mine'));

  await service.saveVersion('test', {text: 'né'});
  await service.saveVersion('test', {upload: '/home/mine.json'});

  const saved = fileVersionRepository.updateVersion.mock.calls.map(
    ([id, {content}]) => [id, Buffer.from(content ?? []).toString()],
  );
  expect(saved).toEqual([
    ['test', 'né'],
    ['test', 'mine'],
  ]);
  expect(taskFilesService.versionChanged.mock.calls).toEqual([
    ['key', 'test'],
    ['key', 'test'],
  ]);
});

it('reads text, and only the size of what isn’t', async () => {
  const {service} = setup();
  expect(await service.readVersion('key', 'test')).toEqual({
    text: 'test',
    size: 4,
  });
  expect(await service.readVersion('key', null)).toEqual({
    text: 'real',
    size: 4,
  });
  disk.set(join(repo, 'key.json'), new Uint8Array([65, 0]));
  expect(await service.readVersion('key', null)).toEqual({text: null, size: 2});
  disk.set(join(repo, 'key.json'), new Uint8Array([0xff, 0xfe, 65]));
  expect(await service.readVersion('key', null)).toEqual({text: null, size: 3});
});

it('renames a version', async () => {
  const {service, fileVersionRepository} = setup();
  await service.renameVersion('test', ' TEST ');
  expect(fileVersionRepository.updateVersion.mock.calls).toEqual([
    ['test', {name: 'TEST'}],
  ]);
  await expect(service.renameVersion('test', 'default')).rejects.toEqual(
    new VersionNameTakenError('Default'),
  );
});

describe('removing', () => {
  it('takes a version, or a file, no task has', async () => {
    const {service, projectFileRepository, fileVersionRepository} = setup();
    await service.removeVersion('test');
    await service.removeFile('key');
    expect(fileVersionRepository.deleteVersion.mock.calls).toEqual([['test']]);
    expect(projectFileRepository.deleteFile.mock.calls).toEqual([['key']]);
  });

  it('keeps both while a task has it', async () => {
    const {service, projectFileRepository, fileVersionRepository} = setup({
      tasks: ['TUK-2'],
    });
    const inUse = new VersionInUseError('Test', ['TUK-2']);
    await expect(service.removeVersion('test')).rejects.toEqual(inUse);
    await expect(service.removeFile('key')).rejects.toEqual(inUse);
    expect(fileVersionRepository.deleteVersion).not.toHaveBeenCalled();
    expect(projectFileRepository.deleteFile).not.toHaveBeenCalled();
  });
});
