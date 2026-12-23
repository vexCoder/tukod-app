import {join} from 'node:path';
import type {
  ProjectRecord,
  ProjectRepository,
  TaskRecord,
  TaskRepository,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import type {
  BinarySize,
  ChangedPath,
  Git,
  HistoryCommit,
} from '@tukod/infra-git';
import {beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import type {Locks} from '../boards/locks';
import {ProjectNotFoundError} from '../projects/project.errors';
import {lineOwners, type OwnedFile} from './line-owners';
import {TaskNotFoundError} from './task.errors';
import {WorktreeService} from './worktree.service';

/**
 * The disk as node:fs shows it here: files by full path, with what is in
 * them, and folders. Nothing touches the real one.
 */
const disk = vi.hoisted(() => ({
  files: new Map<string, string>(),
  folders: new Set<string>(),
}));

/** What node:fs answers for a file that isn't there. */
const missing = vi.hoisted(
  () => (path: string) =>
    Object.assign(new Error(`ENOENT: no such file or directory, '${path}'`), {
      code: 'ENOENT',
    }),
);

// Their contract: a path exists if a file or folder is there; copyFile and
// readFile fail for a file that isn't, and copyFile for a folder that isn't;
// mkdir makes the folder.
vi.mock('node:fs', () => ({
  existsSync: (path: string) => disk.files.has(path) || disk.folders.has(path),
}));
vi.mock('node:fs/promises', async () => {
  const {dirname} = await import('node:path');
  return {
    mkdir: (path: string) => {
      disk.folders.add(path);
      return Promise.resolve(undefined);
    },
    copyFile: (from: string, to: string) => {
      const content = disk.files.get(from);
      if (content === undefined) return Promise.reject(missing(from));
      if (!disk.folders.has(dirname(to))) return Promise.reject(missing(to));
      disk.files.set(to, content);
      return Promise.resolve();
    },
    readFile: (path: string) => {
      const content = disk.files.get(path);
      if (content === undefined) return Promise.reject(missing(path));
      return Promise.resolve(Buffer.from(content));
    },
  };
});
// Whose each part of a diff is has tests of its own.
vi.mock('./line-owners', () => ({lineOwners: vi.fn<typeof lineOwners>()}));

const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};
const repo = join('/work', 'tukod');
const root = join('/data', 'worktrees');
const folder = join(root, 'TUK', 'TUK-1');
/** A ref of TUK-1's, under its hidden refs. */
const ref = (name: 'base' | 'steps' | 'now') => `refs/tukod/TUK-1/${name}`;

const project: ProjectRecord = {
  id: 'p1',
  name: 'tukod',
  key: 'TUK',
  path: repo,
  folders: [],
  baseBranch: 'dev',
  workflowId: null,
  ...stamped,
};

const task = (changes: Partial<TaskRecord> = {}): TaskRecord => ({
  id: 't1',
  projectId: 'p1',
  number: 1,
  title: 'Sessions',
  goal: '',
  scope: '',
  type: 'feat',
  cancelledAt: null,
  worktreePath: folder,
  archivedAt: null,
  cleaning: null,
  fromBranch: 'k8s-dev-deploy',
  columnId: 'doing',
  lastAgentId: null,
  sendCounts: {},
  heldSends: [],
  ...stamped,
  ...changes,
});

/** A work item of t1. */
const item = (
  number: number,
  status: WorkItemRecord['status'] = 'todo',
): WorkItemRecord => ({
  id: `w${number}`,
  taskId: 't1',
  number,
  title: `W${number}`,
  description: '',
  status,
  request: null,
  milestoneId: null,
  goalIds: [],
  tagIds: [],
  outcome: null,
  ...stamped,
});

/** A snapshot git was asked for: of which folder, on top of what, saying what. */
interface Snapshot {
  folder: string;
  parent: string | undefined;
  message: string | undefined;
}

/**
 * A Git that keeps its refs, and answers as its contract says from what the
 * test gives it: the diff, changed files and binary files between two commits
 * (`diffs`, `changes` and `binaries`, keyed `from..to`), the folder's HEAD,
 * changed files and commits on no branch, and the repo's ignored .env files.
 * Its snapshots are the commits s1, s2, … in the order they were taken. A
 * worktree it adds is a folder on the disk, and one it removes is gone.
 */
function fakeGit() {
  const refs = new Map<string, string>();
  const snapshots = new Map<string, Snapshot>();
  const diffs = new Map<string, string>();
  const changes = new Map<string, string[]>();
  const binaries = new Map<string, BinarySize[]>();
  const heads = new Map<string, string>();
  const changedPaths: ChangedPath[] = [];
  const envFiles: string[] = [];
  const onNoBranch = new Map<string, string[]>();
  const git = {
    addWorktree: vi.fn<Git['addWorktree']>().mockImplementation((_, path) => {
      disk.folders.add(path);
      disk.files.set(join(path, '.git'), 'gitdir: …');
      return Promise.resolve();
    }),
    removeWorktree: vi
      .fn<Git['removeWorktree']>()
      .mockImplementation((_, path) => {
        disk.folders.delete(path);
        disk.files.delete(join(path, '.git'));
        return Promise.resolve();
      }),
    ignoredEnvFiles: vi
      .fn<Git['ignoredEnvFiles']>()
      .mockImplementation(() => Promise.resolve(envFiles)),
    snapshot: vi
      .fn<Git['snapshot']>()
      .mockImplementation((from, name, options) => {
        const commit = `s${snapshots.size + 1}`;
        snapshots.set(commit, {
          folder: from,
          parent: options?.parent,
          message: options?.message,
        });
        refs.set(name, commit);
        return Promise.resolve(commit);
      }),
    resolveRef: vi
      .fn<Git['resolveRef']>()
      .mockImplementation((_, name) => Promise.resolve(refs.get(name) ?? null)),
    setRef: vi.fn<Git['setRef']>().mockImplementation((_, name, commit) => {
      refs.set(name, commit);
      return Promise.resolve();
    }),
    deleteRefs: vi.fn<Git['deleteRefs']>().mockImplementation((_, prefix) => {
      for (const name of Array.from(refs.keys())) {
        if (name.startsWith(prefix)) refs.delete(name);
      }
      return Promise.resolve();
    }),
    head: vi
      .fn<Git['head']>()
      .mockImplementation(path => Promise.resolve(heads.get(path) ?? 'c-head')),
    commitsOnNoBranch: vi
      .fn<Git['commitsOnNoBranch']>()
      .mockImplementation((_, commit) =>
        Promise.resolve(onNoBranch.get(commit) ?? []),
      ),
    changedPaths: vi
      .fn<Git['changedPaths']>()
      .mockImplementation(() => Promise.resolve(changedPaths)),
    diff: vi
      .fn<Git['diff']>()
      .mockImplementation((_, from, to) =>
        Promise.resolve(diffs.get(`${from}..${to}`) ?? ''),
      ),
    blobText: vi
      .fn<Git['blobText']>()
      .mockImplementation((_, blob) => Promise.resolve(`text of ${blob}`)),
    changedBetween: vi
      .fn<Git['changedBetween']>()
      .mockImplementation((_, from, to) =>
        Promise.resolve(changes.get(`${from}..${to}`) ?? []),
      ),
    binarySizes: vi
      .fn<Git['binarySizes']>()
      .mockImplementation((_, from, to) =>
        Promise.resolve(binaries.get(`${from}..${to}`) ?? []),
      ),
  };
  return {
    git,
    refs,
    snapshots,
    diffs,
    changes,
    binaries,
    heads,
    changedPaths,
    envFiles,
    onNoBranch,
  };
}

/**
 * Mocks that answer the way the real ones do: `p1` is the only project, the
 * task is `t1` (TUK-1), with `items`, and its folder is on the disk if
 * `there`, and started at the commit `c-base`. The locks run work as it
 * comes, noting the key and what git was asked under it.
 */
function setup({
  stored = task(),
  items = [],
  there = true,
}: {stored?: TaskRecord; items?: WorkItemRecord[]; there?: boolean} = {}) {
  if (there) {
    disk.folders.add(folder);
    disk.files.set(join(folder, '.git'), 'gitdir: …');
  }
  let tasks = [stored];
  const projectRepository = {
    getProject: vi
      .fn<ProjectRepository['getProject']>()
      .mockImplementation(id => Promise.resolve(id === 'p1' ? project : null)),
  };
  const taskRepository = {
    getTask: vi
      .fn<TaskRepository['getTask']>()
      .mockImplementation(id =>
        Promise.resolve(tasks.find(t => t.id === id) ?? null),
      ),
    updateTask: vi
      .fn<TaskRepository['updateTask']>()
      .mockImplementation((id, changes) => {
        const found = tasks.some(t => t.id === id);
        tasks = tasks.map(t => (t.id === id ? {...t, ...changes} : t));
        return Promise.resolve(found);
      }),
  };
  const workItemRepository = {
    listWorkItemsByTask: vi
      .fn<WorkItemRepository['listWorkItemsByTask']>()
      .mockImplementation(taskId =>
        Promise.resolve(items.filter(i => i.taskId === taskId)),
      ),
  };
  const locks = {
    run: vi
      .fn<(key: string, work: () => Promise<unknown>) => Promise<unknown>>()
      .mockImplementation((_, work) => work()),
  };
  // Where new tasks' folders go, as Settings has it now.
  const settings = {root};
  const appSettingsService = {
    worktreeRoot: vi
      .fn<() => Promise<string>>()
      .mockImplementation(() => Promise.resolve(settings.root)),
  };
  const fake = fakeGit();
  fake.refs.set(ref('base'), 'c-base');
  // WorktreeService only uses these methods, so only those are mocked.
  const service = new WorktreeService({
    git: fake.git as unknown as Git,
    locks: locks as unknown as Locks,
    projectRepository: projectRepository as unknown as ProjectRepository,
    taskRepository: taskRepository as unknown as TaskRepository,
    workItemRepository: workItemRepository as unknown as WorkItemRepository,
    appSettingsService,
  });
  return {
    service,
    settings,
    ...fake,
    taskRepository,
    locks,
    items,
    tasks: () => tasks,
  };
}

/** When a mock was first called, to compare the order calls came in. */
const firstCall = (mock: {mock: {invocationCallOrder: number[]}}) =>
  mock.mock.invocationCallOrder[0] ?? Number.NaN;

beforeEach(() => {
  disk.files.clear();
  disk.folders.clear();
  vi.mocked(lineOwners).mockReset();
  vi.mocked(lineOwners).mockResolvedValue([]);
});

describe('makeFolder', () => {
  const fresh = task({id: 't9', number: 9, worktreePath: null});
  const path = join(root, 'TUK', 'TUK-9');

  it("makes the folder from the tip of the branch, named by the task's key in the project's, and says where", async () => {
    const {service, git} = setup({stored: fresh});

    expect(await service.makeFolder(project, fresh, 'k8s-dev-deploy')).toBe(
      path,
    );
    expect(git.addWorktree.mock.calls).toEqual([
      [repo, path, 'k8s-dev-deploy'],
    ]);
  });

  it('makes it under the folder Settings has for new tasks now', async () => {
    const {service, git, settings} = setup({stored: fresh});
    settings.root = join('/elsewhere', 'worktrees');

    const made = await service.makeFolder(project, fresh, 'dev');

    expect(made).toBe(join('/elsewhere', 'worktrees', 'TUK', 'TUK-9'));
    expect(git.addWorktree.mock.calls).toEqual([[repo, made, 'dev']]);
  });

  it("copies the project folder's git-ignored .env files in, where they are in it", async () => {
    const {service, git, envFiles} = setup({stored: fresh});
    envFiles.push('.env', 'apps/web/.env.local');
    disk.files.set(join(repo, '.env'), 'DB=one');
    disk.files.set(join(repo, 'apps', 'web', '.env.local'), 'PORT=3000');

    await service.makeFolder(project, fresh, 'dev');

    expect(git.ignoredEnvFiles).toHaveBeenCalledWith(repo);
    expect(disk.files.get(join(path, '.env'))).toBe('DB=one');
    expect(disk.files.get(join(path, 'apps', 'web', '.env.local'))).toBe(
      'PORT=3000',
    );
  });

  it('keeps the commit it starts from as the one its diff counts from', async () => {
    const {service, git, heads, refs} = setup({stored: fresh});
    heads.set(path, 'c-tip');

    await service.makeFolder(project, fresh, 'dev');

    expect(git.head).toHaveBeenCalledWith(path);
    expect(git.setRef.mock.calls).toEqual([
      [repo, 'refs/tukod/TUK-9/base', 'c-tip'],
    ]);
    expect(refs.get('refs/tukod/TUK-9/base')).toBe('c-tip');
    expect(firstCall(git.addWorktree)).toBeLessThan(firstCall(git.head));
  });

  it("fails as git does when the folder can't be made, copying nothing and keeping no start", async () => {
    const {service, git, envFiles} = setup({stored: fresh});
    envFiles.push('.env');
    disk.files.set(join(repo, '.env'), 'DB=one');
    const refused = new Error(`fatal: '${path}' already exists`);
    git.addWorktree.mockRejectedValue(refused);

    await expect(service.makeFolder(project, fresh, 'dev')).rejects.toBe(
      refused,
    );
    expect(disk.files.has(join(path, '.env'))).toBe(false);
    expect(git.setRef).not.toHaveBeenCalled();
  });
});

describe('snapshots', () => {
  it('are taken when a work item starts and when it stops, each on top of the one before, saying whose what changed since is', async () => {
    const one = item(1);
    const two = item(2);
    const {service, snapshots, refs, locks} = setup({items: [one, two]});

    await service.itemStarted(one);
    await service.itemStopped(one);
    await service.itemStarted(two);
    await service.itemStopped(two);

    expect([...snapshots]).toEqual([
      ['s1', {folder, parent: 'c-base', message: 'between work items'}],
      ['s2', {folder, parent: 's1', message: 'work item w1'}],
      ['s3', {folder, parent: 's2', message: 'between work items'}],
      ['s4', {folder, parent: 's3', message: 'work item w2'}],
    ]);
    expect(refs.get(ref('steps'))).toBe('s4');
    expect(refs.get(ref('base'))).toBe('c-base');
    // The last one seen, should the folder be deleted by hand.
    expect(refs.get(ref('now'))).toBe('s4');
    expect(locks.run.mock.calls.map(([key]) => key)).toEqual(
      Array.from({length: 4}, () => 'folder:t1'),
    );
  });

  it("go on the folder's own commit when no start was kept", async () => {
    const {service, snapshots, refs} = setup({items: [item(1)]});
    refs.clear();

    await service.itemStarted(item(1));

    expect(snapshots.get('s1')).toEqual({
      folder,
      parent: undefined,
      message: 'between work items',
    });
  });

  it("aren't taken once the folder is gone", async () => {
    for (const setUp of [
      setup({stored: task({worktreePath: null}), there: false}),
      setup({there: false}),
    ]) {
      await setUp.service.itemStarted(item(1));
      await setUp.service.itemStopped(item(1));

      expect(setUp.git.snapshot).not.toHaveBeenCalled();
    }
  });
});

describe('removeFolder', () => {
  it('keeps how the folder was last before it goes, so its diff can still be read', async () => {
    const {service, git, snapshots, refs, tasks, locks} = setup({
      items: [item(1, 'done')],
    });
    await service.itemStarted(item(1));
    await service.itemStopped(item(1));

    await service.removeFolder('t1', {forget: false});

    expect(snapshots.get('s3')).toEqual({
      folder,
      parent: 's2',
      message: 'between work items',
    });
    expect(Object.fromEntries(refs)).toEqual({
      [ref('base')]: 'c-base',
      [ref('steps')]: 's2',
      [ref('now')]: 's3',
    });
    expect(git.removeWorktree.mock.calls).toEqual([[repo, folder]]);
    expect(git.snapshot.mock.invocationCallOrder[2] ?? Number.NaN).toBeLessThan(
      firstCall(git.removeWorktree),
    );
    expect(git.deleteRefs).not.toHaveBeenCalled();
    expect(tasks()[0]?.worktreePath).toBeNull();
    expect(locks.run).toHaveBeenLastCalledWith(
      'folder:t1',
      expect.any(Function),
    );
  });

  it("with forget, drops the task's snapshots too, and only its own", async () => {
    const {service, git, refs, tasks} = setup();
    refs.set(ref('steps'), 's7');
    refs.set('refs/tukod/TUK-10/base', 'c-other');

    await service.removeFolder('t1', {forget: true});

    expect(git.snapshot).not.toHaveBeenCalled();
    expect(git.removeWorktree.mock.calls).toEqual([[repo, folder]]);
    expect([...refs.keys()]).toEqual(['refs/tukod/TUK-10/base']);
    expect(tasks()[0]?.worktreePath).toBeNull();
  });

  it('has git let go of one deleted by hand, or emptied, keeping how it was last seen', async () => {
    for (const emptied of [false, true]) {
      const {service, git, refs, tasks} = setup({there: false});
      if (emptied) disk.folders.add(folder);
      refs.set(ref('now'), 's9');

      await service.removeFolder('t1', {forget: false});

      expect(git.snapshot).not.toHaveBeenCalled();
      expect(git.removeWorktree.mock.calls).toEqual([[repo, folder]]);
      expect(Object.fromEntries(refs)).toEqual({
        [ref('base')]: 'c-base',
        [ref('now')]: 's9',
      });
      expect(tasks()[0]?.worktreePath).toBeNull();
    }
  });

  it('can be asked again once the folder is gone', async () => {
    const {service, git, refs} = setup({
      stored: task({worktreePath: null}),
      there: false,
    });

    await service.removeFolder('t1', {forget: false});
    expect(refs.get(ref('base'))).toBe('c-base');
    await service.removeFolder('t1', {forget: true});

    expect(git.removeWorktree).not.toHaveBeenCalled();
    expect(refs.size).toBe(0);
  });

  it("keeps the task's folder and snapshots when git can't remove it, and says why", async () => {
    const {service, git, refs, tasks} = setup();
    const refused = new Error('error: failed to delete: Permission denied');
    git.removeWorktree.mockRejectedValue(refused);

    await expect(service.removeFolder('t1', {forget: true})).rejects.toBe(
      refused,
    );
    expect(tasks()[0]?.worktreePath).toBe(folder);
    expect(refs.get(ref('base'))).toBe('c-base');
  });
});

describe('leftovers', () => {
  it("names the changed files the project's folder doesn't have the same", async () => {
    const {service, git, changedPaths, locks} = setup();
    changedPaths.push(
      {path: 'src/new.ts', status: '??'},
      {path: 'src/same.ts', status: ' M'},
      {path: 'src/other.ts', status: ' M'},
      {path: 'src/gone.ts', status: ' D'},
      {path: 'src/gone-there-too.ts', status: 'D '},
    );
    disk.files.set(join(folder, 'src/new.ts'), 'new');
    disk.files.set(join(folder, 'src/same.ts'), 'same');
    disk.files.set(join(repo, 'src/same.ts'), 'same');
    disk.files.set(join(folder, 'src/other.ts'), 'mine');
    disk.files.set(join(repo, 'src/other.ts'), 'theirs');
    disk.files.set(join(repo, 'src/gone.ts'), 'still there');

    expect(await service.leftovers('t1')).toEqual({
      uncommitted: ['src/new.ts', 'src/other.ts', 'src/gone.ts (deleted)'],
      commitsOnNoBranch: [],
    });
    expect(git.changedPaths).toHaveBeenCalledWith(folder);
    expect(locks.run).toHaveBeenCalledWith('folder:t1', expect.any(Function));
  });

  it("names the commits up to the folder's own no branch has", async () => {
    const {service, git, heads, onNoBranch} = setup();
    heads.set(folder, 'c-work');
    onNoBranch.set('c-work', ['c-work', 'c-before']);

    expect(await service.leftovers('t1')).toEqual({
      uncommitted: [],
      commitsOnNoBranch: ['c-work', 'c-before'],
    });
    expect(git.commitsOnNoBranch).toHaveBeenCalledWith(folder, 'c-work');
  });

  it('finds nothing to lose once the folder is gone', async () => {
    for (const setUp of [
      setup({stored: task({worktreePath: null}), there: false}),
      setup({there: false}),
    ]) {
      setUp.changedPaths.push({path: 'a.ts', status: '??'});

      expect(await setUp.service.leftovers('t1')).toEqual({
        uncommitted: [],
        commitsOnNoBranch: [],
      });
      expect(setUp.git.changedPaths).not.toHaveBeenCalled();
    }
  });
});

describe('taskDiff', () => {
  const files: Array<OwnedFile<number>> = [
    {
      path: 'a.ts',
      owners: [1],
      added: [{from: 1, to: 2, owners: [1]}],
      deleted: [],
    },
  ];
  const sizes: BinarySize[] = [{path: 'logo.png', before: null, after: 2048}];

  it("is one diff from where the folder started to the folder as it is now, with each part's work items", async () => {
    const {service, snapshots, refs, diffs, binaries, locks} = setup({
      items: [item(1, 'done'), item(2)],
    });
    refs.set(ref('steps'), 'c-step');
    diffs.set('c-base..s1', 'the patch');
    binaries.set('c-base..s1', sizes);
    vi.mocked(lineOwners).mockResolvedValue(files);

    expect(await service.taskDiff('t1')).toEqual({
      patch: 'the patch',
      live: true,
      base: {branch: 'k8s-dev-deploy', commit: 'c-base'},
      binaries: sizes,
      files,
    });
    expect([...snapshots]).toEqual([
      ['s1', {folder, parent: 'c-step', message: 'between work items'}],
    ]);
    // Looking at the diff isn't a step of the work.
    expect(refs.get(ref('steps'))).toBe('c-step');
    expect(refs.get(ref('now'))).toBe('s1');
    expect(locks.run).toHaveBeenCalledWith('folder:t1', expect.any(Function));
  });

  it("reads whose a snapshot is from what it says: a work item's by its number, no one's between them or once it's removed", async () => {
    const {service, git} = setup({items: [item(1, 'done'), item(3, 'done')]});

    await service.taskDiff('t1');

    expect(lineOwners).toHaveBeenCalledExactlyOnceWith(git, repo, {
      from: 'c-base',
      to: 's1',
      order: [1, 3],
      ownerOf: expect.any(Function),
    });
    const {ownerOf} = vi.mocked(lineOwners).mock.calls[0]?.[2] ?? {};
    const says = (message: string): HistoryCommit => ({
      commit: 'c',
      message,
      files: [],
    });
    expect(
      [
        'work item w3',
        'work item w1',
        'between work items',
        // W2 was removed: what it changed is no one's.
        'work item w2',
        // A commit an agent made in the folder itself.
        'fix: the work item w1',
      ].map(message => ownerOf?.(says(message))),
    ).toEqual([3, 1, null, null, null]);
  });

  it('gives what changed since the last snapshot to the work item being done now', async () => {
    const {service, snapshots, refs} = setup({
      items: [item(1, 'done'), item(2, 'active')],
    });
    refs.set(ref('steps'), 'c-step');

    await service.taskDiff('t1');

    expect(snapshots.get('s1')).toEqual({
      folder,
      parent: 'c-step',
      message: 'work item w2',
    });
  });

  it('shows how the folder was last once it is gone', async () => {
    const {service, git, diffs} = setup({items: [item(1, 'done')]});
    await service.removeFolder('t1', {forget: false});
    git.snapshot.mockClear();
    diffs.set('c-base..s1', 'the last patch');

    expect(await service.taskDiff('t1')).toMatchObject({
      patch: 'the last patch',
      live: false,
      base: {branch: 'k8s-dev-deploy', commit: 'c-base'},
    });
    expect(git.snapshot).not.toHaveBeenCalled();
  });

  it('shows what its last work item left when the folder was deleted by hand', async () => {
    const {service, diffs} = setup({items: [item(1, 'done')]});
    await service.itemStarted(item(1));
    await service.itemStopped(item(1));
    disk.folders.delete(folder);
    disk.files.delete(join(folder, '.git'));
    diffs.set('c-base..s2', 'what W1 changed');

    expect(await service.taskDiff('t1')).toMatchObject({
      patch: 'what W1 changed',
      live: false,
      base: {branch: 'k8s-dev-deploy', commit: 'c-base'},
    });
  });

  it('is empty for a task that never had a folder', async () => {
    const {service, git, refs} = setup({
      stored: task({worktreePath: null}),
      there: false,
    });
    refs.clear();

    expect(await service.taskDiff('t1')).toEqual({
      patch: '',
      live: false,
      base: null,
      binaries: [],
      files: [],
    });
    expect(git.diff).not.toHaveBeenCalled();
    expect(lineOwners).not.toHaveBeenCalled();
  });
});

describe('fileText', () => {
  it("reads the blob from the project's repo, once the task's folder is gone too", async () => {
    const {service, git} = setup({stored: task({worktreePath: null})});

    expect(await service.fileText('t1', 'abc123')).toBe('text of abc123');
    expect(git.blobText).toHaveBeenCalledExactlyOnceWith(repo, 'abc123');
  });

  it('refuses a task that is gone', async () => {
    const {service} = setup();

    await expect(service.fileText('t9', 'abc123')).rejects.toThrow(
      TaskNotFoundError,
    );
  });
});

describe('changedFiles', () => {
  it('names the files that differ from where the folder started to the folder now', async () => {
    const {service, changes, git} = setup();
    changes.set('c-base..s1', ['a.ts', 'b.ts']);

    expect(await service.changedFiles('t1')).toEqual(['a.ts', 'b.ts']);
    expect(git.changedBetween.mock.calls).toEqual([[repo, 'c-base', 's1']]);
  });

  it('names none for a task that never had a folder', async () => {
    const {service, refs, git} = setup({
      stored: task({worktreePath: null}),
      there: false,
    });
    refs.clear();

    expect(await service.changedFiles('t1')).toEqual([]);
    expect(git.changedBetween).not.toHaveBeenCalled();
  });
});

describe('a task that is gone, or whose project is', () => {
  it('is refused, with nothing done to any folder', async () => {
    const {service, git} = setup({stored: task({projectId: 'p2'})});
    const calls = [
      (id: string) => service.removeFolder(id, {forget: true}),
      (id: string) => service.itemStarted({...item(1), taskId: id}),
      (id: string) => service.itemStopped({...item(1), taskId: id}),
      (id: string) => service.leftovers(id),
      (id: string) => service.taskDiff(id),
      (id: string) => service.changedFiles(id),
    ];

    for (const call of calls) {
      await expect(call('nope')).rejects.toStrictEqual(
        new TaskNotFoundError('nope'),
      );
      await expect(call('t1')).rejects.toStrictEqual(
        new ProjectNotFoundError('p2'),
      );
    }
    expect(git.snapshot).not.toHaveBeenCalled();
    expect(git.removeWorktree).not.toHaveBeenCalled();
    expect(git.deleteRefs).not.toHaveBeenCalled();
  });
});
