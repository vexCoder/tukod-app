// Envs and files with versions, on real git and real folders.
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {type Database, openDatabase} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {
  DefaultReadOnlyError,
  EnvFileError,
  EnvNotFoundError,
  LineNameError,
  NoFileThereError,
  NotIgnoredError,
  OutsideProjectError,
  ProjectFileTakenError,
  type TaskFilesInput,
  type TaskState,
  VersionInUseError,
  VersionNameTakenError,
} from '../src/index';
import {git, makeRepo, type TestRepo} from './repo';
import {servicesFor} from './services';

// Real git: slow on some machines, slower with other test files at once.
vi.setConfig({testTimeout: 60_000, hookTimeout: 60_000});

let repo: TestRepo;
let db: Database;
let services: ReturnType<typeof servicesFor>;
let projectId: string;

function write(folder: string, path: string, content: string | Uint8Array) {
  const file = join(folder, path);
  mkdirSync(dirname(file), {recursive: true});
  writeFileSync(file, content);
}

/** What the file says, or `null` if it isn't there. */
const read = (folder: string, path: string) =>
  existsSync(join(folder, path))
    ? readFileSync(join(folder, path), 'utf8')
    : null;

beforeEach(async () => {
  repo = makeRepo('tukod-envs-');
  write(repo.repo, '.gitignore', '.env\n.env.*\n*.key\nsecrets/\n');
  write(repo.repo, 'kept.json', '{}');
  git(repo.repo, 'add', '--all');
  git(repo.repo, 'commit', '--quiet', '-m', 'app');
  write(repo.repo, '.env', '# database\nDB_HOST=shared.example.com\n');
  write(repo.repo, 'api/.env', 'PORT=3000\n');
  db = await openDatabase({kind: 'sqlite', path: ':memory:'});
  services = servicesFor(db, {worktreeRoot: repo.worktreeRoot});
  await services.workflowService.seedWorkflows();
  ({id: projectId} = await services.projectService.addProject({
    folder: repo.repo,
    name: 'app',
    key: 'TUK',
    baseBranch: 'dev',
  }));
});

afterEach(async () => {
  await services.graphRunner.settle();
  services.stopListening();
  await services.agentHost.close();
  await db.close();
  repo.remove();
});

/** A task with a folder, and that folder. */
async function newTask(
  picks: TaskFilesInput = {},
): Promise<TaskState & {folder: string}> {
  const task = await services.taskService.createTask(projectId, {
    title: 'Sessions',
    type: 'feat',
    ...picks,
  });
  return {...task, folder: task.worktreePath as string};
}

const LOCAL = [{path: '.env', text: 'DB_HOST=localhost\n'}];

/** An env with only a .env, on this computer. */
const localEnv = () =>
  services.envService.addEnv(projectId, {
    name: 'Local',
    text: LOCAL[0]!.text,
  });

describe('envs', () => {
  it("gives a task the project's own .env files without a word, and the env picked in their place", async () => {
    const local = await localEnv();

    const usual = await newTask();
    const picked = await newTask({envId: local.id});

    expect(usual).toMatchObject({envId: null, envBy: null});
    expect(read(usual.folder, '.env')).toBe(
      '# database\nDB_HOST=shared.example.com\n',
    );
    expect(read(usual.folder, 'api/.env')).toBe('PORT=3000\n');
    expect(picked).toMatchObject({envId: local.id, envBy: {kind: 'person'}});
    expect(read(picked.folder, '.env')).toBe('DB_HOST=localhost\n');
    // It has no api/.env, so nothing of the project's own slips in.
    expect(read(picked.folder, 'api/.env')).toBeNull();
    expect(read(repo.repo, '.env')).toContain('shared.example.com');
  });

  it('starts one from a copy of Default, with every .env file, which then changes on its own', async () => {
    const copy = await services.envService.addEnv(projectId, {
      name: 'Docker',
      copyOf: null,
    });
    write(repo.repo, '.env', 'DB_HOST=moved.example.com\n');

    const byPath = (files: ReadonlyArray<{path: string; text: string}>) =>
      Object.fromEntries(files.map(({path, text}) => [path, text]));
    expect(
      byPath(await services.envService.readEnv(projectId, copy.id)),
    ).toEqual({
      '.env': '# database\nDB_HOST=shared.example.com\n',
      'api/.env': 'PORT=3000\n',
    });
    // Default is read as it is now.
    expect(byPath(await services.envService.readEnv(projectId, null))).toEqual({
      '.env': 'DB_HOST=moved.example.com\n',
      'api/.env': 'PORT=3000\n',
    });
  });

  it('swaps what is in the folder when a task gets another, and puts Default back', async () => {
    const local = await localEnv();
    const task = await newTask();
    const changed = vi.fn<(id: string) => void>();
    services.boardEvents.watch(changed);

    await services.taskFilesService.setFiles(
      task.id,
      {envId: local.id},
      {kind: 'agent', name: 'Build'},
    );

    expect(read(task.folder, '.env')).toBe('DB_HOST=localhost\n');
    expect(read(task.folder, 'api/.env')).toBeNull();
    expect(await services.taskService.getTask(task.id)).toMatchObject({
      envId: local.id,
      envBy: {kind: 'agent', name: 'Build'},
    });
    expect(changed).toHaveBeenCalledTimes(1);

    await services.taskFilesService.setFiles(
      task.id,
      {envId: null},
      {kind: 'person'},
    );

    expect(read(task.folder, '.env')).toContain('shared.example.com');
    expect(read(task.folder, 'api/.env')).toBe('PORT=3000\n');
    // What tukod puts there is never a change of the task.
    expect(git(task.folder, 'status', '--porcelain')).toBe('');
  });

  it('puts what is saved in the folders of the tasks that have it, and in no other', async () => {
    const local = await localEnv();
    const picked = await newTask({envId: local.id});
    const usual = await newTask();

    await services.envService.saveEnv(local.id, [
      {path: 'api/.env', text: 'PORT=4000\n'},
    ]);

    expect(read(picked.folder, 'api/.env')).toBe('PORT=4000\n');
    expect(read(picked.folder, '.env')).toBeNull();
    expect(read(usual.folder, 'api/.env')).toBe('PORT=3000\n');
  });

  it("isn't removed while a task that isn't archived has it", async () => {
    const local = await localEnv();
    const task = await newTask({envId: local.id});

    await expect(services.envService.removeEnv(local.id)).rejects.toEqual(
      new VersionInUseError('Local', ['TUK-1']),
    );

    await services.taskService.archiveTask(task.id);
    await services.envService.removeEnv(local.id);
    expect(await services.envService.listEnvs(projectId)).toEqual([]);
  });

  it('refuses a name taken, another project’s env, and a .env git would keep', async () => {
    const local = await localEnv();
    await expect(
      services.envService.addEnv(projectId, {name: 'default'}),
    ).rejects.toEqual(new VersionNameTakenError('Default'));
    await expect(
      services.envService.renameEnv(local.id, 'DEFAULT'),
    ).rejects.toBeInstanceOf(VersionNameTakenError);
    await services.envService.renameEnv(local.id, 'local');

    const other = makeRepo('tukod-envs-other-');
    try {
      const {id} = await services.projectService.addProject({
        folder: other.repo,
        key: 'OTH',
        baseBranch: 'dev',
      });
      await expect(
        services.envService.readEnv(id, local.id),
      ).rejects.toBeInstanceOf(EnvNotFoundError);
      await expect(
        services.taskService.createTask(id, {
          title: 'A',
          type: 'fix',
          envId: local.id,
        }),
      ).rejects.toBeInstanceOf(EnvNotFoundError);
      expect(await services.taskService.listTasks(id)).toEqual([]);
      // Nothing there ignores .env: an agent could commit it.
      await expect(
        services.envService.addEnv(id, {name: 'Local', text: 'A=1'}),
      ).rejects.toBeInstanceOf(NotIgnoredError);
    } finally {
      other.remove();
    }
  });
});

describe('files', () => {
  it('gives tasks the project’s own, or the version picked, at the same path', async () => {
    write(repo.repo, 'secrets/key.json', 'real');
    const upload = join(repo.dir, 'my-test-key.json');
    const bytes = new Uint8Array([0, 1, 255, 13, 10]);
    writeFileSync(upload, bytes);
    const file = await services.projectFileService.addFile(
      projectId,
      join(repo.repo, 'secrets', 'key.json'),
    );
    const test = await services.projectFileService.addVersion(file.id, 'Test', {
      upload,
    });

    const usual = await newTask();
    const picked = await newTask({
      files: [{fileId: file.id, versionId: test.id}],
    });

    expect(await services.projectFileService.listFiles(projectId)).toEqual([
      {...file, path: 'secrets/key.json', inProject: true, versions: [test]},
    ]);
    expect(test).toMatchObject({name: 'Test', size: 5});
    expect(read(usual.folder, 'secrets/key.json')).toBe('real');
    expect([...readFileSync(join(picked.folder, 'secrets/key.json'))]).toEqual([
      ...bytes,
    ]);
    expect(read(repo.repo, 'secrets/key.json')).toBe('real');
  });

  it('has nothing for Default where the project has no file, and takes a version away again', async () => {
    const upload = join(repo.dir, 'one.key');
    writeFileSync(upload, 'one');
    const file = await services.projectFileService.addFile(
      projectId,
      'certs/local.key',
    );
    const one = await services.projectFileService.addVersion(file.id, 'One', {
      upload,
    });
    const task = await newTask();
    const pick = (versionId: string | null) =>
      services.taskFilesService.setFiles(
        task.id,
        {files: [{fileId: file.id, versionId}]},
        {kind: 'chat'},
      );

    expect(file.inProject).toBe(false);
    expect(read(task.folder, 'certs/local.key')).toBeNull();
    await pick(one.id);
    expect(read(task.folder, 'certs/local.key')).toBe('one');
    expect((await services.taskService.getTask(task.id))?.filePicks).toEqual([
      {fileId: file.id, versionId: one.id, by: {kind: 'chat'}},
    ]);
    await pick(null);
    expect(read(task.folder, 'certs/local.key')).toBeNull();
    expect((await services.taskService.getTask(task.id))?.filePicks).toEqual(
      [],
    );
  });

  it('duplicates, reads and changes a version, in the folders of the tasks that have it too', async () => {
    write(repo.repo, 'app.key', 'real é');
    const {projectFileService} = services;
    const file = await projectFileService.addFile(projectId, 'app.key');
    const copy = await projectFileService.addVersion(file.id, 'Copy', {
      copyOf: null,
    });
    const task = await newTask({
      files: [{fileId: file.id, versionId: copy.id}],
    });
    expect(await projectFileService.readVersion(file.id, copy.id)).toEqual({
      text: 'real é',
      size: 7,
    });

    await projectFileService.saveVersion(copy.id, {text: 'fake'});

    expect(read(task.folder, 'app.key')).toBe('fake');
    const again = await projectFileService.addVersion(file.id, 'Again', {
      copyOf: copy.id,
    });
    expect(await projectFileService.readVersion(file.id, again.id)).toEqual({
      text: 'fake',
      size: 4,
    });
    expect(await projectFileService.readVersion(file.id, null)).toMatchObject({
      text: 'real é',
    });
    const binary = join(repo.dir, 'b.bin');
    writeFileSync(binary, new Uint8Array([1, 0, 2]));
    await projectFileService.saveVersion(again.id, {upload: binary});
    expect(await projectFileService.readVersion(file.id, again.id)).toEqual({
      text: null,
      size: 3,
    });
  });

  it('keeps a version, and its file, while a task that isn’t archived has it', async () => {
    write(repo.repo, 'app.key', 'real');
    const {projectFileService} = services;
    const file = await projectFileService.addFile(projectId, 'app.key');
    const copy = await projectFileService.addVersion(file.id, 'Copy', {
      copyOf: null,
    });
    const task = await newTask({
      files: [{fileId: file.id, versionId: copy.id}],
    });
    const inUse = new VersionInUseError('Copy', ['TUK-1']);

    await expect(projectFileService.removeVersion(copy.id)).rejects.toEqual(
      inUse,
    );
    await expect(projectFileService.removeFile(file.id)).rejects.toEqual(inUse);

    await services.taskFilesService.setFiles(
      task.id,
      {files: [{fileId: file.id, versionId: null}]},
      {kind: 'person'},
    );
    await projectFileService.removeFile(file.id);
    expect(await projectFileService.listFiles(projectId)).toEqual([]);
    // Only the list forgets it.
    expect(read(repo.repo, 'app.key')).toBe('real');
  });

  it.each([
    ['kept.json', NotIgnoredError],
    ['notes.txt', NotIgnoredError],
    ['.env', EnvFileError],
    ['api/.env.local', EnvFileError],
    ['../outside.key', OutsideProjectError],
    ['secrets', NoFileThereError],
  ])('refuses to add %s', async (path, error) => {
    write(repo.repo, 'secrets/key.json', 'real');
    await expect(
      services.projectFileService.addFile(projectId, path),
    ).rejects.toBeInstanceOf(error);
  });

  it('refuses the same file twice, a version of nothing, and an upload that isn’t there', async () => {
    const {projectFileService} = services;
    const file = await projectFileService.addFile(projectId, 'app.key');
    await expect(
      projectFileService.addFile(projectId, './app.key'),
    ).rejects.toBeInstanceOf(ProjectFileTakenError);
    await expect(
      projectFileService.addVersion(file.id, 'A', {copyOf: null}),
    ).rejects.toBeInstanceOf(NoFileThereError);
    await expect(
      projectFileService.addVersion(file.id, 'A', {
        upload: join(repo.dir, 'nope'),
      }),
    ).rejects.toBeInstanceOf(NoFileThereError);
  });
});

describe('the tools', () => {
  /** Calls one of the tools given by name. */
  const caller =
    (tools: ReadonlyArray<{name: string; run: unknown}>) =>
    async (name: string, input: object): Promise<string> => {
      const tool = tools.find(t => t.name === name);
      const run = tool?.run as (input: object) => Promise<string>;
      return run(input);
    };

  /** The project chat's tools, and what watchers were told changed. */
  async function chat() {
    const {tools} = await services.projectService.sessionOptions(projectId);
    const told: string[] = [];
    services.projectEvents.watch(id => told.push(id));
    return {call: caller(tools ?? []), told};
  }
  const envText = async (name: string) => {
    const envs = await services.envService.listEnvs(projectId);
    const env = envs.find(one => one.name === name);
    return services.envService.readEnv(projectId, env?.id ?? 'none');
  };

  it('let the chat add, change and remove envs, telling the pages each time', async () => {
    const {call, told} = await chat();

    await call('add_env', {name: 'Local', copy_of: 'Default'});
    expect(await call('read_env', {env: 'Local'})).toBe(
      '- .env: DB_HOST\n- api/.env: PORT',
    );
    expect(told).toEqual([projectId]);
    const task = await newTask({
      envId: (await services.envService.listEnvs(projectId))[0]!.id,
    });

    await call('update_env', {
      env: 'local',
      new_name: 'Docker',
      set: [
        {name: 'DB_HOST', value: 'localhost'},
        {name: 'DB_PASS', value: 'a #b'},
      ],
    });
    await call('update_env', {
      env: 'Docker',
      file: 'api/.env',
      set: [{name: 'HOST', value: '::1'}],
      remove: ['PORT'],
    });

    const after = '# database\nDB_HOST=localhost\nDB_PASS="a #b"\n';
    expect(await envText('Docker')).toEqual([
      {path: '.env', text: after},
      {path: 'api/.env', text: 'HOST=::1\n'},
    ]);
    expect(read(task.folder, '.env')).toBe(after);
    expect(told).toHaveLength(3);

    await expect(call('remove_env', {env: 'Docker'})).rejects.toEqual(
      new VersionInUseError('Docker', ['TUK-1']),
    );
    await services.taskService.archiveTask(task.id);
    await call('remove_env', {env: 'Docker'});
    expect(await call('list_envs', {})).toBe('- env: Default');
  });

  it('never let the chat change Default, or a line a .env can’t have', async () => {
    const {call, told} = await chat();
    await call('add_env', {name: 'Local', text: 'A=1\n'});
    for (const [name, input] of [
      ['update_env', {env: 'Default', set: [{name: 'A', value: '1'}]}],
      ['remove_env', {env: 'default'}],
    ] as const) {
      await expect(call(name, input)).rejects.toEqual(
        new DefaultReadOnlyError(),
      );
    }
    await expect(
      call('update_env', {env: 'Local', set: [{name: 'MY KEY', value: ''}]}),
    ).rejects.toEqual(new LineNameError('MY KEY'));
    expect(await envText('Local')).toEqual([{path: '.env', text: 'A=1\n'}]);
    expect(read(repo.repo, '.env')).toContain('shared.example.com');
    expect(told).toHaveLength(1);
  });

  it('let the chat add a file with versions, change them, and take them away', async () => {
    write(repo.repo, 'app.key', 'real');
    const upload = join(repo.dir, 'mine.key');
    writeFileSync(upload, 'mine');
    const {call} = await chat();
    const says = async (version: string) => {
      const [file] = await services.projectFileService.listFiles(projectId);
      const found = file!.versions.find(({name}) => name === version);
      return (
        await services.projectFileService.readVersion(file!.id, found!.id)
      ).text;
    };

    await call('add_file', {path: 'app.key'});
    await call('add_file_version', {path: 'app.key', name: 'Copy'});
    await call('add_file_version', {path: 'app.key', name: 'Mine', upload});
    await call('add_file_version', {path: 'app.key', name: 'Text', text: 'hi'});
    await call('add_file_version', {
      path: 'app.key',
      name: 'Mine too',
      copy_of: 'Mine',
    });
    expect(
      await Promise.all(['Copy', 'Mine', 'Text', 'Mine too'].map(says)),
    ).toEqual(['real', 'mine', 'hi', 'mine']);

    await call('update_file_version', {
      path: 'app.key',
      version: 'Text',
      new_name: 'Test',
      text: 'changed',
    });
    expect(await says('Test')).toBe('changed');
    await expect(
      call('update_file_version', {
        path: 'app.key',
        version: 'Default',
        text: 'x',
      }),
    ).rejects.toEqual(new DefaultReadOnlyError());

    await call('remove_file_version', {path: 'app.key', version: 'Copy'});
    expect(await call('list_envs', {})).toBe(
      '- env: Default\n- app.key: Default, Mine, Mine too, Test',
    );
    await call('remove_file', {path: 'app.key'});
    expect(await call('list_envs', {})).toBe('- env: Default');
    expect(read(repo.repo, 'app.key')).toBe('real');
  });

  it('let the chat see the names, never what is in them, and pick for a task', async () => {
    await localEnv();
    write(repo.repo, 'app.key', 'real');
    const file = await services.projectFileService.addFile(
      projectId,
      'app.key',
    );
    await services.projectFileService.addVersion(file.id, 'Test', {
      copyOf: null,
    });
    const {tools} = await services.projectService.sessionOptions(projectId);
    const call = caller(tools ?? []);

    expect(await call('list_envs', {})).toBe(
      '- env: Default, Local\n- app.key: Default, Test',
    );
    await call('create_task', {
      title: 'Delete templates',
      type: 'feat',
      env: 'local',
    });
    await call('update_task', {
      task: 'TUK-1',
      files: [{path: 'app.key', version: 'Test'}],
    });

    expect(await call('list_envs', {task: 'TUK-1'})).toBe(
      '- env: Default, Local (the task has this one)\n- app.key: Default, Test (the task has this one)',
    );
    const [task] = await services.taskService.listTasks(projectId);
    expect(task).toMatchObject({
      title: 'Delete templates',
      envBy: {kind: 'chat'},
      filePicks: [{by: {kind: 'chat'}}],
    });
    await expect(
      call('create_task', {title: 'B', type: 'feat', env: 'Prod'}),
    ).rejects.toEqual(new EnvNotFoundError('Prod'));
  });
});
