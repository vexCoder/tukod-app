import {join} from 'node:path';
import type {
  EnvRecord,
  EnvRepository,
  FileVersionRecord,
  FileVersionRepository,
  PickedBy,
  ProjectFileRecord,
  ProjectFileRepository,
  ProjectRecord,
  ProjectRepository,
  TaskRecord,
  TaskRepository,
} from '@tukod/infra-db';
import {beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import type {BoardEvents} from '../boards/board-events';
import type {Locks} from '../boards/locks';
import {NoWorktreeError, TaskNotFoundError} from '../tasks/task.errors';
import {
  EnvNotFoundError,
  FileVersionNotFoundError,
  ProjectFileNotFoundError,
} from './files.errors';
import {TaskFilesService} from './task-files.service';

/** The disk as node:fs shows it here, by full path. Nothing touches the real one. */
const disk = vi.hoisted(() => ({
  files: new Map<string, string>(),
  folders: new Set<string>(),
}));

// Their contract: a path exists if a file or folder is there; copyFile fails
// for a file that isn't, and it and writeFile for a folder that isn't; mkdir
// makes the folder; rm with force passes over what isn't there.
vi.mock('node:fs', () => ({
  existsSync: (path: string) => disk.files.has(path) || disk.folders.has(path),
}));
vi.mock('node:fs/promises', async () => {
  const {dirname} = await import('node:path');
  const put = (path: string, content: string | undefined) => {
    if (content === undefined || !disk.folders.has(dirname(path))) {
      return Promise.reject(new Error(`ENOENT: ${path}`));
    }
    disk.files.set(path, content);
    return Promise.resolve();
  };
  return {
    mkdir: (path: string) => {
      disk.folders.add(path);
      return Promise.resolve(undefined);
    },
    copyFile: (from: string, to: string) => put(to, disk.files.get(from)),
    writeFile: (path: string, content: string | Uint8Array) =>
      put(path, Buffer.from(content as string).toString()),
    rm: (path: string, {force}: {force: boolean}) => {
      if (!disk.files.delete(path) && !force) {
        return Promise.reject(new Error(`ENOENT: ${path}`));
      }
      return Promise.resolve();
    },
  };
});

const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};
const repo = join('/work', 'app');
const folder = join('/data', 'TUK-1');
const PERSON: PickedBy = {kind: 'person'};
const BUILD: PickedBy = {kind: 'agent', name: 'Build'};

const project = {id: 'p1', key: 'TUK', path: repo} as ProjectRecord;
const env = (
  id: string,
  name: string,
  files: EnvRecord['files'],
): EnvRecord => ({
  id,
  projectId: 'p1',
  name,
  files,
  ...stamped,
});
const LOCAL = env('local', 'Local', [{path: '.env', text: 'DB=here'}]);
const STAGING = env('staging', 'Staging', [
  {path: '.env', text: 'DB=staging'},
  {path: 'web/.env', text: 'URL=staging'},
]);
const OTHERS = {...env('theirs', 'Theirs', []), projectId: 'p2'};
const KEY: ProjectFileRecord = {
  id: 'key',
  projectId: 'p1',
  path: 'config/key.json',
  ...stamped,
};
const TEST: FileVersionRecord = {
  id: 'test',
  fileId: 'key',
  name: 'Test',
  content: Buffer.from('test key'),
  ...stamped,
};

const task = (changes: Partial<TaskRecord> = {}) =>
  ({
    id: 't1',
    projectId: 'p1',
    number: 1,
    worktreePath: folder,
    archivedAt: null,
    envId: null,
    envBy: null,
    filePicks: [],
    ...changes,
  }) as TaskRecord;

/** `p1` has two envs and one file with one version; its own .env files are .env and api/.env. */
function setup(tasks: TaskRecord[] = [task()]) {
  const envs = [LOCAL, STAGING, OTHERS];
  const find = <T extends {id: string}>(list: T[]) =>
    vi.fn<(id: string) => Promise<T | null>>(id =>
      Promise.resolve(list.find(x => x.id === id) ?? null),
    );
  const taskRepository = {
    getTask: find(tasks),
    listTasksByProject: vi.fn<TaskRepository['listTasksByProject']>(() =>
      Promise.resolve(tasks),
    ),
    updateTask: vi.fn<TaskRepository['updateTask']>().mockResolvedValue(true),
  };
  const locks = {
    run: vi.fn<(key: string, work: () => Promise<unknown>) => Promise<unknown>>(
      (_, work) => work(),
    ),
  };
  const boardEvents = {changed: vi.fn<BoardEvents['changed']>()};
  // TaskFilesService only uses these methods, so only those are mocked.
  const service = new TaskFilesService({
    projectRepository: {
      getProject: find([project]),
    } as unknown as ProjectRepository,
    taskRepository: taskRepository as unknown as TaskRepository,
    envRepository: {
      getEnv: find(envs),
      listEnvsByProject: (id: string) =>
        Promise.resolve(envs.filter(e => e.projectId === id)),
    } as unknown as EnvRepository,
    projectFileRepository: {
      getFile: find([KEY]),
      listFilesByProject: () => Promise.resolve([KEY]),
    } as unknown as ProjectFileRepository,
    fileVersionRepository: {
      getVersion: find([TEST]),
      listVersionsByFile: () => Promise.resolve([TEST]),
    } as unknown as FileVersionRepository,
    git: {ignoredEnvFiles: () => Promise.resolve(['.env', 'api/.env'])},
    locks: locks as unknown as Locks,
    boardEvents: boardEvents as unknown as BoardEvents,
  });
  return {service, taskRepository, locks, boardEvents};
}

/** What is in a task's folder, by path. */
const inside = (at = folder) =>
  Object.fromEntries(
    [...disk.files]
      .filter(([path]) => path.startsWith(join(at, '/')))
      .map(([path, text]) => [
        path.slice(at.length + 1).replaceAll('\\', '/'),
        text,
      ]),
  );

const put = (at: string, files: Record<string, string>) => {
  for (const [path, text] of Object.entries(files)) {
    disk.files.set(join(at, path), text);
  }
};

const OWN = {'.env': 'DB=shared', 'api/.env': 'PORT=1'};

beforeEach(() => {
  disk.files.clear();
  disk.folders.clear();
  disk.folders.add(folder);
  put(repo, OWN);
});

describe('picksFor', () => {
  it('is Default, picked by nobody, without a word', async () => {
    const {service} = setup();
    expect(await service.picksFor('p1', {}, PERSON)).toEqual({
      envId: null,
      envBy: null,
      filePicks: [],
    });
  });

  it('keeps who picked, and only the files that aren’t Default', async () => {
    const {service} = setup();
    const pick = (versionId: string | null) =>
      service.picksFor(
        'p1',
        {envId: 'local', files: [{fileId: 'key', versionId}]},
        {kind: 'chat'},
      );
    expect(await pick('test')).toEqual({
      envId: 'local',
      envBy: {kind: 'chat'},
      filePicks: [{fileId: 'key', versionId: 'test', by: {kind: 'chat'}}],
    });
    expect((await pick(null)).filePicks).toEqual([]);
  });

  it('refuses what isn’t the project’s', async () => {
    const {service} = setup();
    await expect(
      service.picksFor('p1', {envId: 'theirs'}, PERSON),
    ).rejects.toEqual(new EnvNotFoundError('theirs'));
    await expect(
      service.picksFor(
        'p1',
        {files: [{fileId: 'nope', versionId: null}]},
        PERSON,
      ),
    ).rejects.toEqual(new ProjectFileNotFoundError('nope'));
    await expect(
      service.picksFor(
        'p1',
        {files: [{fileId: 'key', versionId: 'nope'}]},
        PERSON,
      ),
    ).rejects.toEqual(new FileVersionNotFoundError('nope'));
  });
});

describe('idsOf', () => {
  it('finds each by name, ignoring case, and gives only what is named', async () => {
    const {service} = setup();
    expect(await service.idsOf('p1', {})).toEqual({});
    expect(
      await service.idsOf('p1', {
        env: 'local',
        files: [{path: 'config/key.json', version: 'TEST'}],
      }),
    ).toEqual({
      envId: 'local',
      files: [{fileId: 'key', versionId: 'test'}],
    });
    expect(
      await service.idsOf('p1', {
        env: 'default',
        files: [{path: 'config/key.json', version: 'Default'}],
      }),
    ).toEqual({envId: null, files: [{fileId: 'key', versionId: null}]});
  });

  it('refuses a name the project doesn’t have', async () => {
    const {service} = setup();
    await expect(service.idsOf('p1', {env: 'Theirs'})).rejects.toEqual(
      new EnvNotFoundError('Theirs'),
    );
    await expect(
      service.idsOf('p1', {files: [{path: 'a.key', version: 'Test'}]}),
    ).rejects.toEqual(new ProjectFileNotFoundError('a.key'));
    await expect(
      service.idsOf('p1', {
        files: [{path: 'config/key.json', version: 'Prod'}],
      }),
    ).rejects.toEqual(new FileVersionNotFoundError('Prod'));
  });
});

describe('fillFolder', () => {
  it('puts the project’s own in for Default, and nothing for a file it hasn’t', async () => {
    const {service} = setup();
    await service.fillFolder(project, task(), folder);
    expect(inside()).toEqual(OWN);

    put(repo, {'config/key.json': 'real key'});
    await service.fillFolder(project, task(), folder);
    expect(inside()).toEqual({...OWN, 'config/key.json': 'real key'});
  });

  it('puts in only what the env has, and the version picked', async () => {
    const {service} = setup();
    put(repo, {'config/key.json': 'real key'});

    await service.fillFolder(
      project,
      task({
        envId: 'local',
        filePicks: [{fileId: 'key', versionId: 'test', by: PERSON}],
      }),
      folder,
    );

    expect(inside()).toEqual({
      '.env': 'DB=here',
      'config/key.json': 'test key',
    });
  });
});

describe('setFiles', () => {
  it('swaps the env, takes away what only the old one had, saves who picked it, and tells the board', async () => {
    const {service, taskRepository, locks, boardEvents} = setup();
    put(folder, {...OWN, 'src/a.ts': 'mine'});

    await service.setFiles('t1', {envId: 'staging'}, BUILD);

    expect(inside()).toEqual({
      '.env': 'DB=staging',
      'web/.env': 'URL=staging',
      'src/a.ts': 'mine',
    });
    expect(taskRepository.updateTask.mock.calls).toEqual([
      ['t1', {envId: 'staging', envBy: BUILD}],
    ]);
    expect(boardEvents.changed.mock.calls).toEqual([['t1']]);
    expect(locks.run.mock.calls.map(([key]) => key)).toEqual(['folder:t1']);
  });

  it('puts Default back in place of a version, and forgets the pick', async () => {
    const {service, taskRepository} = setup([
      task({filePicks: [{fileId: 'key', versionId: 'test', by: PERSON}]}),
    ]);
    put(folder, {'config/key.json': 'test key'});

    await service.setFiles(
      't1',
      {files: [{fileId: 'key', versionId: null}]},
      BUILD,
    );

    expect(inside()).toEqual({});
    expect(taskRepository.updateTask.mock.calls).toEqual([
      ['t1', {filePicks: []}],
    ]);
  });

  it('does nothing for what it has already', async () => {
    const {service, taskRepository, boardEvents} = setup([
      task({envId: 'local', envBy: PERSON}),
    ]);
    // The agent changed its copy: it stays.
    put(folder, {'.env': 'DB=mine'});

    await service.setFiles(
      't1',
      {envId: 'local', files: [{fileId: 'key', versionId: null}]},
      BUILD,
    );

    expect(inside()).toEqual({'.env': 'DB=mine'});
    expect(taskRepository.updateTask).not.toHaveBeenCalled();
    expect(boardEvents.changed).not.toHaveBeenCalled();
  });

  it('refuses another project’s env, a task that is gone, and one whose folder is', async () => {
    const {service} = setup([task(), task({id: 't2', worktreePath: null})]);
    put(folder, OWN);

    await expect(
      service.setFiles('t1', {envId: 'theirs'}, PERSON),
    ).rejects.toEqual(new EnvNotFoundError('theirs'));
    expect(inside()).toEqual(OWN);
    await expect(
      service.setFiles('nope', {envId: 'local'}, PERSON),
    ).rejects.toEqual(new TaskNotFoundError('nope'));
    await expect(
      service.setFiles('t2', {envId: 'local'}, PERSON),
    ).rejects.toEqual(new NoWorktreeError('TUK-1'));
  });
});

describe('when an env or a version changes', () => {
  const second = join('/data', 'TUK-2');
  const picked = {
    envId: 'local',
    filePicks: [{fileId: 'key', versionId: 'test', by: PERSON}],
  };

  it('goes in the folders of the tasks that have it, not in others, nor where there is none', async () => {
    const {service} = setup([
      task(picked),
      task({id: 't2', worktreePath: second}),
      task({id: 't3', worktreePath: null, ...picked}),
    ]);
    disk.folders.add(second);
    put(folder, {'.env': 'DB=here', 'old/.env': 'A=1'});

    await service.envChanged(
      {...LOCAL, files: [{path: '.env', text: 'DB=new'}]},
      ['.env', 'old/.env'],
    );
    await service.versionChanged('key', 'test');

    expect(inside()).toEqual({
      '.env': 'DB=new',
      'config/key.json': 'test key',
    });
    expect(inside(second)).toEqual({});
  });

  it('says which tasks that aren’t archived have it', async () => {
    const {service} = setup([
      task(picked),
      task({id: 't2', number: 2}),
      task({id: 't3', number: 3, archivedAt: new Date(1), ...picked}),
      task({id: 't4', number: 4, ...picked}),
    ]);
    expect(await service.tasksWithEnv('p1', 'local')).toEqual([
      'TUK-1',
      'TUK-4',
    ]);
    expect(await service.tasksWithVersion('p1', 'test')).toEqual([
      'TUK-1',
      'TUK-4',
    ]);
  });
});

describe('what an agent is told of them', () => {
  it('names each env and version, never what is in them, and which a task has', async () => {
    const {service} = setup();
    expect(await service.describe('p1')).toBe(
      '- env: Default, Local, Staging\n- config/key.json: Default, Test',
    );
    expect(await service.describe('p1', task({envId: 'local'}))).toBe(
      '- env: Default, Local (the task has this one), Staging\n- config/key.json: Default (the task has this one), Test',
    );
  });
});
