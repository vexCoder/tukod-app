import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import {dirname, join} from 'node:path';
import {openDatabase, type Database} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {
  TaskNotFoundError,
  WorktreeRootInProjectError,
  type TaskState,
} from '../src/index';
import {git, makeRepo, type TestRepo} from './repo';
import {servicesFor} from './services';

// Real git, a lot of it: slow on some machines, slower with other test files at once.
vi.setConfig({testTimeout: 60_000, hookTimeout: 60_000});

let repo: TestRepo;
let db: Database;
let services: ReturnType<typeof servicesFor>;
let projectId: string;

/** Writes a file of these lines, making its folders. */
function write(folder: string, path: string, ...lines: string[]) {
  const file = join(folder, path);
  mkdirSync(dirname(file), {recursive: true});
  writeFileSync(file, lines.map(line => `${line}\n`).join(''));
}

const read = (folder: string, path: string) =>
  readFileSync(join(folder, path), 'utf8');

/** The project's hidden refs under the prefix, without it. */
const refsUnder = (prefix: string) =>
  git(repo.repo, 'for-each-ref', '--format=%(refname)', prefix)
    .split('\n')
    .filter(ref => ref !== '')
    .map(ref => ref.slice(prefix.length));

/** How many worktrees the repo has, its own folder among them. */
const worktrees = () =>
  git(repo.repo, 'worktree', 'list', '--porcelain')
    .split('\n')
    .filter(line => line.startsWith('worktree ')).length;

const SETTINGS = [
  'export const settings = {',
  "  name: 'app',",
  '  timeout: 5,',
  '  retries: 0,',
  '};',
];

beforeEach(async () => {
  repo = makeRepo('tukod-folders-');
  write(repo.repo, '.gitignore', '.env', '.env.*', 'node_modules/');
  write(repo.repo, 'src/settings.ts', ...SETTINGS);
  write(repo.repo, 'src/old.ts', 'export const a = 1;', 'export const b = 2;');
  git(repo.repo, 'add', '--all');
  git(repo.repo, 'commit', '--quiet', '-m', 'app');
  write(repo.repo, '.env', 'KEY=1');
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
  // What agents' ended turns set off is over before anything closes.
  await services.graphRunner.settle();
  services.stopListening();
  await services.agentHost.close();
  await db.close();
  repo.remove();
});

/** TUK-1 with work items of these titles, and its folder. */
async function taskWith(...titles: string[]) {
  const task = await services.taskService.createTask(projectId, {
    type: 'feat',
    title: 'Sessions',
  });
  for (const title of titles) {
    await services.workItemService.addWorkItem(task.id, {title});
  }
  return {task, folder: task.worktreePath as string};
}

/** Does the work item as its agent would: starts, changes the folder, stops. */
async function doItem(task: TaskState, number: number, work: () => void) {
  const item = await services.workItemService.getWorkItem(task.id, number);
  await services.worktreeService.itemStarted(item);
  work();
  await services.worktreeService.itemStopped(item);
}

/** One file of the task's diff: whose it is, and whose each part is. */
async function partsOf(task: TaskState, path: string) {
  const {files} = await services.worktreeService.taskDiff(task.id);
  return files.find(file => file.path === path);
}

describe("a task's folder", () => {
  it('is a copy of the branch the task starts from, on no branch, with its .env files, where Settings says', async () => {
    const {task, folder} = await taskWith();

    expect(folder).toBe(join(repo.worktreeRoot, 'TUK', 'TUK-1'));
    expect(read(folder, 'src/settings.ts')).toContain('timeout: 5');
    expect(read(folder, '.env')).toBe('KEY=1\n');
    expect(git(folder, 'branch', '--show-current')).toBe('');
    expect(git(folder, 'rev-parse', 'HEAD')).toBe(
      git(repo.repo, 'rev-parse', 'dev'),
    );
    expect(task.fromBranch).toBe('dev');
  });

  it('goes without what connects to other computers, until the person picks it to stay', async () => {
    const {envLoginService, agentSessionService, graphRunner} = services;
    const env = join(repo.repo, '.env');
    write(
      repo.repo,
      '.env',
      'KEY=1',
      'DATABASE_URL=postgres://ann:pw@db.example.com/app',
      'CACHE_URL=redis://cache.example.com',
    );
    /** What Build isn't to read, on a new task. */
    const offLimits = async (task: TaskState) => {
      const board = await services.workflowService.boardOf(projectId);
      const session = await agentSessionService.sessionFor(
        task,
        board!.agents[0]!,
      );
      return (await agentSessionService.sessionOptions(session)).offLimits;
    };

    const first = await taskWith();
    expect(read(first.folder, '.env')).toBe(
      [
        'KEY=1',
        '# DATABASE_URL is left out by tukod: it connects to another computer',
        '# CACHE_URL is left out by tukod: it connects to another computer',
        '',
      ].join('\n'),
    );
    expect(await offLimits(first.task)).toEqual([env]);
    expect(await envLoginService.listLogins(projectId)).toEqual(
      ['DATABASE_URL', 'CACHE_URL'].map(name => ({
        name,
        files: ['.env'],
        choice: null,
        local: null,
      })),
    );

    await envLoginService.pickLogins(projectId, [
      {
        name: 'DATABASE_URL',
        choice: 'local',
        local: 'postgres://localhost/app',
      },
      {name: 'CACHE_URL', choice: 'allow', local: null},
    ]);
    const second = await taskWith();
    expect(read(second.folder, '.env')).toBe(
      [
        'KEY=1',
        'DATABASE_URL=postgres://localhost/app',
        'CACHE_URL=redis://cache.example.com',
        '',
      ].join('\n'),
    );

    await envLoginService.pickLogins(projectId, [
      {name: 'DATABASE_URL', choice: 'allow', local: null},
    ]);
    expect(await offLimits(second.task)).toBeUndefined();
    await graphRunner.settle();
  });

  it('refuses a place for folders inside a project', async () => {
    await expect(
      services.appSettingsService.setWorktreeRoot(join(repo.repo, 'trees')),
    ).rejects.toThrow(WorktreeRootInProjectError);

    const {folder} = await taskWith();
    expect(folder).toBe(join(repo.worktreeRoot, 'TUK', 'TUK-1'));
  });

  it('goes with the task when it is deleted, snapshots and all, while its branches stay', async () => {
    const {task, folder} = await taskWith('Timeout');
    await doItem(task, 1, () => write(folder, 'src/new.ts', 'new'));
    git(folder, 'switch', '--quiet', '-c', 'feat/sessions');
    expect(refsUnder('refs/tukod/TUK-1/')).not.toEqual([]);

    await services.taskService.deleteTask(task.id);

    expect(existsSync(folder)).toBe(false);
    expect(worktrees()).toBe(1);
    expect(refsUnder('refs/tukod/TUK-1/')).toEqual([]);
    expect(git(repo.repo, 'branch', '--list', 'feat/sessions')).toContain(
      'feat/sessions',
    );
  });

  it('says what would be lost with it: changes the project does not have, and commits on no branch', async () => {
    const {task, folder} = await taskWith('Timeout');
    write(folder, 'src/new.ts', 'new');
    write(folder, 'src/handed.ts', 'handed over');
    write(repo.repo, 'src/handed.ts', 'handed over');
    rmSync(join(folder, 'src/old.ts'));

    const {uncommitted, commitsOnNoBranch} =
      await services.worktreeService.leftovers(task.id);
    expect(uncommitted.sort()).toEqual(['src/new.ts', 'src/old.ts (deleted)']);
    expect(commitsOnNoBranch).toEqual([]);

    git(folder, 'add', '--all');
    git(folder, 'commit', '--quiet', '-m', 'work');
    expect(await services.worktreeService.leftovers(task.id)).toEqual({
      uncommitted: [],
      commitsOnNoBranch: [git(folder, 'rev-parse', 'HEAD')],
    });

    git(folder, 'switch', '--quiet', '-c', 'feat/sessions');
    expect(await services.worktreeService.leftovers(task.id)).toEqual({
      uncommitted: [],
      commitsOnNoBranch: [],
    });
  });
});

describe("a task's diff", () => {
  it('shows only what is there now, each part marked with every work item that changed it', async () => {
    const {task, folder} = await taskWith('Timeout', 'Retries', 'Slow net');
    const set = (timeout: number, retries: number) =>
      write(
        folder,
        'src/settings.ts',
        ...SETTINGS.map(line =>
          line
            .replace('timeout: 5', `timeout: ${timeout}`)
            .replace('retries: 0', `retries: ${retries}`),
        ),
      );
    await doItem(task, 1, () => set(10, 0));
    await doItem(task, 2, () => set(20, 3));
    await doItem(task, 3, () => set(30, 3));

    const diff = await services.worktreeService.taskDiff(task.id);

    expect(diff.live).toBe(true);
    expect(diff.base).toEqual({
      branch: 'dev',
      commit: git(repo.repo, 'rev-parse', 'dev'),
    });
    expect(diff.patch).toContain('+  timeout: 30,');
    expect(diff.patch).not.toContain('timeout: 10');
    expect(diff.patch).not.toContain('timeout: 20');
    expect(diff.files).toEqual([
      {
        path: 'src/settings.ts',
        owners: [1, 2, 3],
        added: [
          {from: 3, to: 3, owners: [1, 2, 3]},
          {from: 4, to: 4, owners: [2]},
        ],
        deleted: [
          {from: 3, to: 3, owners: [1]},
          {from: 4, to: 4, owners: [2]},
        ],
      },
    ]);
  });

  it("keeps a new file its author's when another work item adds a line on top and indents it", async () => {
    const {task, folder} = await taskWith('Files', 'Wrap');
    const body = [
      'const read = (path) => load(path);',
      'const save = (path, text) => store(path, text);',
      'const drop = (path) => remove(path);',
    ];
    await doItem(task, 1, () => write(folder, 'src/files.ts', ...body));
    await doItem(task, 2, () =>
      write(
        folder,
        'src/files.ts',
        'export function files() {',
        ...body.map(line => `  ${line}`),
        '}',
      ),
    );

    expect(await partsOf(task, 'src/files.ts')).toEqual({
      path: 'src/files.ts',
      owners: [1, 2],
      added: [
        {from: 1, to: 1, owners: [2]},
        {from: 2, to: 4, owners: [1]},
        {from: 5, to: 5, owners: [2]},
      ],
      deleted: [],
    });
  });

  it('marks deleted code with who deleted it, in a file that moved and one that is gone', async () => {
    const {task, folder} = await taskWith('Drop b', 'Move', 'Drop settings');
    await doItem(task, 1, () =>
      write(folder, 'src/old.ts', 'export const a = 1;'),
    );
    await doItem(task, 2, () => {
      rmSync(join(folder, 'src/old.ts'));
      write(folder, 'src/moved.ts', 'export const a = 1;');
    });
    await doItem(task, 3, () => rmSync(join(folder, 'src/settings.ts')));

    expect(await partsOf(task, 'src/settings.ts')).toEqual({
      path: 'src/settings.ts',
      owners: [3],
      added: [],
      deleted: [{from: 1, to: 5, owners: [3]}],
    });
    const moved = await partsOf(task, 'src/moved.ts');
    expect(moved?.deleted).toEqual([{from: 2, to: 2, owners: [1]}]);
  });

  it('gives what changed while no work item was being done to no one, and what changes now to the one being done', async () => {
    const {task, folder} = await taskWith('One', 'Two');
    await doItem(task, 1, () => write(folder, 'one.ts', 'one'));
    write(folder, 'between.ts', 'by hand');
    const two = await services.workItemService.getWorkItem(task.id, 2);
    await services.worktreeService.itemStarted(two);
    await db.workItems.updateWorkItem(two.id, {status: 'active'});
    write(folder, 'two.ts', 'two');

    const {files} = await services.worktreeService.taskDiff(task.id);

    expect(files.map(({path, owners}) => [path, owners])).toEqual([
      ['between.ts', []],
      ['one.ts', [1]],
      ['two.ts', [2]],
    ]);
  });

  it('still reads the same after the task commits its work, and once its folder is gone', async () => {
    const {task, folder} = await taskWith('One', 'Two');
    await doItem(task, 1, () => write(folder, 'one.ts', 'one'));
    git(folder, 'switch', '--quiet', '-c', 'feat/one');
    git(folder, 'add', '--all');
    git(folder, 'commit', '--quiet', '-m', 'one');
    await doItem(task, 2, () => write(folder, 'two.ts', 'two'));
    const before = await services.worktreeService.taskDiff(task.id);
    expect(before.files.map(({path, owners}) => [path, owners])).toEqual([
      ['one.ts', [1]],
      ['two.ts', [2]],
    ]);

    await services.worktreeService.removeFolder(task.id, {forget: false});

    expect(existsSync(folder)).toBe(false);
    expect(await services.worktreeService.taskDiff(task.id)).toEqual({
      ...before,
      live: false,
    });
  });

  it('refuses a task that is gone', async () => {
    await expect(services.worktreeService.taskDiff('nope')).rejects.toThrow(
      TaskNotFoundError,
    );
  });
});
