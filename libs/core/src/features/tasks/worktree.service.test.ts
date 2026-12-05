import {join} from 'node:path';
import type {
  ProjectRecord,
  ProjectRepository,
  TaskRecord,
  TaskRepository,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import type {ApplyResult, BinarySize, ChangedPath, Git} from '@tukod/infra-git';
import type {Shell} from '@tukod/infra-shell';
import {beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {OwnWorkItemError} from '../boards/board.errors';
import type {Locks} from '../boards/locks';
import {NoWorktreeError, TaskNotFoundError} from './task.errors';
import {WorkItemNotFoundError} from './work-item.errors';
import {
  BIG_FILE_BYTES,
  combinedLock,
  type Leftovers,
  WorktreeService,
} from './worktree.service';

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
// readFile fail for a file that isn't; mkdir makes the folder.
vi.mock('node:fs', () => ({
  existsSync: (path: string) => disk.files.has(path) || disk.folders.has(path),
}));
vi.mock('node:fs/promises', () => ({
  mkdir: (path: string) => {
    disk.folders.add(path);
    return Promise.resolve(undefined);
  },
  copyFile: (from: string, to: string) => {
    const content = disk.files.get(from);
    if (content === undefined) return Promise.reject(missing(from));
    disk.files.set(to, content);
    return Promise.resolve();
  },
  readFile: (path: string) => {
    const content = disk.files.get(path);
    if (content === undefined) return Promise.reject(missing(path));
    return Promise.resolve(Buffer.from(content));
  },
}));

const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};
const repo = join('/work', 'tukod');
const root = join('/data', 'worktrees');
const taskFolder = join(root, 'TUK', 'TUK-1');
const combined = join(taskFolder, 'combined');
const folderOf = (number: number) => join(taskFolder, `W${number}`);
/** A ref of TUK-1's, under its hidden refs. */
const ref = (owner: string, name: string) =>
  `refs/tukod/TUK-1/${owner}/${name}`;

const project: ProjectRecord = {
  id: 'p1',
  name: 'tukod',
  key: 'TUK',
  path: repo,
  folders: [],
  baseBranch: 'dev',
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
  worktreePath: combined,
  approvedAt: null,
  fromBranch: 'dev',
  ...stamped,
  ...changes,
});

/** A work item of t1, with its own folder or, with `null`, none. */
const item = (
  number: number,
  worktreePath: string | null = folderOf(number),
): WorkItemRecord => ({
  id: `w${number}`,
  taskId: 't1',
  number,
  title: `W${number}`,
  description: '',
  columnId: 'doing',
  milestoneId: null,
  goalIds: [],
  tagIds: [],
  outcome: null,
  worktreePath,
  sendCounts: {},
  heldSend: null,
  ...stamped,
});

/**
 * A Git that keeps its refs, and answers as its contract says from what the
 * test gives it: the commit a snapshot of each folder makes (`now`), the
 * patch and changed files between two commits (`patches`, `changes`, both
 * keyed `from..to`, a ref read as the commit it names), each folder's HEAD,
 * changed files and commits on no branch, the sizes of the repo's files, and
 * its ignored .env files. A worktree it adds is a folder on the disk, and one
 * it removes is gone. Patches apply cleanly unless a test says not.
 */
function fakeGit() {
  const refs = new Map<string, string>();
  const now = new Map<string, string>();
  const patches = new Map<string, string>();
  const changes = new Map<string, string[]>();
  const heads = new Map<string, string>();
  const changedPaths = new Map<string, ChangedPath[]>();
  const sizes = new Map<string, number>();
  const binaries = new Map<string, BinarySize[]>();
  let envFiles: string[] = [];
  let noBranch = 0;
  let snapshots = 0;
  const commitOf = (name: string) => refs.get(name) ?? name;
  const between = (from: string, to: string) =>
    `${commitOf(from)}..${commitOf(to)}`;
  const clean: ApplyResult = {ok: true, conflicts: [], message: null};
  const git = {
    addWorktree: vi.fn<Git['addWorktree']>().mockImplementation((_, path) => {
      disk.folders.add(path);
      return Promise.resolve();
    }),
    removeWorktree: vi
      .fn<Git['removeWorktree']>()
      .mockImplementation((_, path) => {
        disk.folders.delete(path);
        return Promise.resolve();
      }),
    filesOver: vi
      .fn<Git['filesOver']>()
      .mockImplementation((_, __, bytes) =>
        Promise.resolve(
          [...sizes].filter(([, size]) => size > bytes).map(([path]) => path),
        ),
      ),
    ignoredEnvFiles: vi
      .fn<Git['ignoredEnvFiles']>()
      .mockImplementation(() => Promise.resolve(envFiles)),
    snapshot: vi.fn<Git['snapshot']>().mockImplementation((folder, name) => {
      snapshots += 1;
      const commit = now.get(folder) ?? `snap-${snapshots}`;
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
    listRefs: vi
      .fn<Git['listRefs']>()
      .mockImplementation((_, prefix) =>
        Promise.resolve(
          [...refs.keys()].filter(r => r.startsWith(prefix)).sort(),
        ),
      ),
    deleteRefs: vi.fn<Git['deleteRefs']>().mockImplementation((_, prefix) => {
      for (const name of refs.keys()) {
        if (name.startsWith(prefix)) refs.delete(name);
      }
      return Promise.resolve();
    }),
    head: vi
      .fn<Git['head']>()
      .mockImplementation(folder =>
        Promise.resolve(heads.get(folder) ?? 'c-head'),
      ),
    commitsOnNoBranch: vi
      .fn<Git['commitsOnNoBranch']>()
      .mockImplementation(() => Promise.resolve(noBranch)),
    patch: vi
      .fn<Git['patch']>()
      .mockImplementation((_, from, to) =>
        Promise.resolve(patches.get(between(from, to)) ?? ''),
      ),
    apply: vi.fn<Git['apply']>().mockResolvedValue(clean),
    resetHard: vi.fn<Git['resetHard']>().mockResolvedValue(),
    restoreFiles: vi.fn<Git['restoreFiles']>().mockResolvedValue(),
    applyToCommit: vi.fn<Git['applyToCommit']>().mockResolvedValue(null),
    changedPaths: vi
      .fn<Git['changedPaths']>()
      .mockImplementation(folder =>
        Promise.resolve(changedPaths.get(folder) ?? []),
      ),
    diff: vi
      .fn<Git['diff']>()
      .mockImplementation((_, from, to) =>
        Promise.resolve(
          to === undefined ? '' : (patches.get(between(from, to)) ?? ''),
        ),
      ),
    changedBetween: vi
      .fn<Git['changedBetween']>()
      .mockImplementation((_, from, to) =>
        Promise.resolve(changes.get(between(from, to)) ?? []),
      ),
    binarySizes: vi
      .fn<Git['binarySizes']>()
      .mockImplementation((_, from, to) =>
        Promise.resolve(binaries.get(between(from, to)) ?? []),
      ),
  };
  return {
    git,
    refs,
    now,
    patches,
    changes,
    heads,
    changedPaths,
    sizes,
    binaries,
    setEnvFiles: (files: string[]) => {
      envFiles = files;
    },
    setNoBranch: (count: number) => {
      noBranch = count;
    },
  };
}

/**
 * Mocks that answer the way the real ones do: `p1` is the only project, the
 * task is `t1` (TUK-1), with `items`, and the folders in `folders` are on the
 * disk. The locks run work as it comes, noting the key.
 */
function setup(
  stored: TaskRecord = task(),
  items: WorkItemRecord[] = [],
  folders: string[] = [combined, ...items.flatMap(i => i.worktreePath ?? [])],
) {
  disk.files.clear();
  disk.folders.clear();
  for (const folder of folders) disk.folders.add(folder);
  let tasks = [stored];
  let workItems = [...items];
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
    getWorkItem: vi
      .fn<WorkItemRepository['getWorkItem']>()
      .mockImplementation(id =>
        Promise.resolve(workItems.find(i => i.id === id) ?? null),
      ),
    getWorkItemByNumber: vi
      .fn<WorkItemRepository['getWorkItemByNumber']>()
      .mockImplementation((taskId, number) =>
        Promise.resolve(
          workItems.find(i => i.taskId === taskId && i.number === number) ??
            null,
        ),
      ),
    listWorkItemsByTask: vi
      .fn<WorkItemRepository['listWorkItemsByTask']>()
      .mockImplementation(taskId =>
        Promise.resolve(workItems.filter(i => i.taskId === taskId)),
      ),
    updateWorkItem: vi
      .fn<WorkItemRepository['updateWorkItem']>()
      .mockImplementation((id, changes) => {
        const found = workItems.some(i => i.id === id);
        workItems = workItems.map(i => (i.id === id ? {...i, ...changes} : i));
        return Promise.resolve(found);
      }),
  };
  const locks = {
    run: vi
      .fn<(key: string, work: () => Promise<unknown>) => Promise<unknown>>()
      .mockImplementation((_, work) => work()),
  };
  // Where new tasks' folders go, as Settings has it now.
  let rootNow = root;
  const appSettingsService = {
    worktreeRoot: vi
      .fn<() => Promise<string>>()
      .mockImplementation(() => Promise.resolve(rootNow)),
  };
  const fake = fakeGit();
  // WorktreeService only uses these methods, so only those are mocked; no
  // command is run in these tests.
  const service = new WorktreeService({
    git: fake.git as unknown as Git,
    shell: {} as Shell,
    locks: locks as unknown as Locks,
    projectRepository: projectRepository as unknown as ProjectRepository,
    taskRepository: taskRepository as unknown as TaskRepository,
    workItemRepository: workItemRepository as unknown as WorkItemRepository,
    appSettingsService,
  });
  return {
    service,
    setRoot: (to: string) => {
      rootNow = to;
    },
    ...fake,
    taskRepository,
    workItemRepository,
    locks,
    tasks: () => tasks,
    items: () => workItems,
  };
}

/** When a mock was first called, to compare the order calls came in. */
const firstCall = (mock: {mock: {invocationCallOrder: number[]}}) =>
  mock.mock.invocationCallOrder[0] ?? Number.NaN;

beforeEach(() => {
  disk.files.clear();
  disk.folders.clear();
});

describe('makeCombined', () => {
  const fresh = task({id: 't9', number: 9, worktreePath: null});
  const path = join(root, 'TUK', 'TUK-9', 'combined');

  it("makes the combined folder from the tip of the branch, in the task's folder, and says where", async () => {
    const {service, git} = setup(fresh, [], []);

    expect(await service.makeCombined(project, fresh, 'k8s-dev-deploy')).toBe(
      path,
    );
    expect(git.addWorktree.mock.calls).toEqual([
      [repo, path, 'k8s-dev-deploy'],
    ]);
  });

  it('makes it under the folder Settings has for new tasks now', async () => {
    const {service, git, setRoot} = setup(fresh, [], []);
    const moved = join('/elsewhere', 'worktrees');
    setRoot(moved);

    const made = await service.makeCombined(project, fresh, 'dev');

    expect(made).toBe(join(moved, 'TUK', 'TUK-9', 'combined'));
    expect(git.addWorktree.mock.calls).toEqual([[repo, made, 'dev']]);
  });

  it("copies the project folder's git-ignored .env files in, where they are in it", async () => {
    const {service, git, setEnvFiles} = setup(fresh, [], []);
    setEnvFiles(['.env', 'apps/web/.env.local']);
    disk.files.set(join(repo, '.env'), 'DB=one');
    disk.files.set(join(repo, 'apps', 'web', '.env.local'), 'PORT=3000');

    await service.makeCombined(project, fresh, 'dev');

    expect(git.ignoredEnvFiles).toHaveBeenCalledWith(repo);
    expect(disk.files.get(join(path, '.env'))).toBe('DB=one');
    expect(disk.files.get(join(path, 'apps', 'web', '.env.local'))).toBe(
      'PORT=3000',
    );
  });

  it('keeps the commit it starts from as the base its diff counts from', async () => {
    const {service, git, heads, refs} = setup(fresh, [], []);
    heads.set(path, 'c-tip');

    await service.makeCombined(project, fresh, 'dev');

    expect(git.head).toHaveBeenCalledWith(path);
    expect(refs.get('refs/tukod/TUK-9/combined/base')).toBe('c-tip');
    expect(firstCall(git.addWorktree)).toBeLessThan(firstCall(git.head));
  });

  it("fails as git does when the folder can't be made, copying nothing and keeping no base", async () => {
    const {service, git, refs, setEnvFiles} = setup(fresh, [], []);
    setEnvFiles(['.env']);
    disk.files.set(join(repo, '.env'), 'DB=one');
    const refused = new Error(`fatal: '${path}' already exists`);
    git.addWorktree.mockRejectedValue(refused);

    await expect(service.makeCombined(project, fresh, 'dev')).rejects.toBe(
      refused,
    );
    expect(disk.files.has(join(path, '.env'))).toBe(false);
    expect(refs.size).toBe(0);
  });
});

describe('makeItemFolder', () => {
  it("makes the work item's folder from a snapshot of the combined folder as it is now, leaving big files out, and saves where it is", async () => {
    const {service, git, now, refs, sizes, items, locks} = setup(task(), [
      item(2, null),
    ]);
    now.set(combined, 'c-combined');
    sizes.set('src/app.ts', 4_000);
    sizes.set('media/intro.mp4', 50_000_000);
    sizes.set('media/logo.png', BIG_FILE_BYTES);

    expect(await service.makeItemFolder('w2')).toBe(folderOf(2));

    expect(git.snapshot.mock.calls).toEqual([[combined, ref('W2', 'base')]]);
    expect(refs.get(ref('W2', 'base'))).toBe('c-combined');
    expect(git.filesOver.mock.calls).toEqual([
      [repo, 'c-combined', BIG_FILE_BYTES],
    ]);
    expect(git.addWorktree.mock.calls).toEqual([
      [repo, folderOf(2), 'c-combined', {leaveOut: ['media/intro.mp4']}],
    ]);
    expect(items()[0]?.worktreePath).toBe(folderOf(2));
    expect(locks.run).toHaveBeenCalledWith(
      combinedLock('t1'),
      expect.any(Function),
    );
  });

  it("makes it beside its task's combined folder, even once new tasks' folders go elsewhere", async () => {
    const {service, git, setRoot} = setup(task(), [item(2, null)]);
    setRoot(join('/elsewhere', 'worktrees'));

    expect(await service.makeItemFolder('w2')).toBe(folderOf(2));
    expect(git.addWorktree.mock.calls[0]?.[1]).toBe(folderOf(2));
  });

  it('makes none for a task whose combined folder is gone', async () => {
    for (const setUp of [
      setup(task({worktreePath: null}), [item(2, null)], []),
      setup(task(), [item(2, null)], []),
    ]) {
      expect(await setUp.service.makeItemFolder('w2')).toBeNull();
      expect(setUp.git.snapshot).not.toHaveBeenCalled();
      expect(setUp.git.addWorktree).not.toHaveBeenCalled();
      expect(setUp.items()[0]?.worktreePath).toBeNull();
    }
  });
});

describe('sendToCombined', () => {
  /** W2, with its folder, started from `c-base`, and now `c-now`. */
  const ready = () => {
    const setUp = setup(task(), [item(2)]);
    setUp.refs.set(ref('W2', 'base'), 'c-base');
    setUp.now.set(folderOf(2), 'c-now');
    setUp.now.set(combined, 'c-kept');
    return setUp;
  };

  it('sends what changed in its folder since it started, the first time, and marks it sent', async () => {
    const {service, git, patches, refs, locks} = ready();
    patches.set('c-base..c-now', 'diff --git a/src/a.ts b/src/a.ts');

    expect(await service.sendToCombined('w2')).toEqual({
      ok: true,
      conflicts: [],
      message: null,
    });

    expect(git.snapshot).toHaveBeenCalledWith(folderOf(2), ref('W2', 'now'));
    expect(git.apply.mock.calls).toEqual([
      [combined, 'diff --git a/src/a.ts b/src/a.ts'],
    ]);
    expect(refs.get(ref('W2', 'sent'))).toBe('c-now');
    expect(locks.run).toHaveBeenCalledWith(
      combinedLock('t1'),
      expect.any(Function),
    );
  });

  it('sends only what changed since it last sent, replacing that version', async () => {
    const {service, git, patches, refs} = ready();
    refs.set(ref('W2', 'sent'), 'c-sent');
    patches.set('c-base..c-now', 'everything');
    patches.set('c-sent..c-now', 'since the last send');

    await service.sendToCombined('w2');

    expect(git.apply.mock.calls).toEqual([[combined, 'since the last send']]);
    expect(refs.get(ref('W2', 'sent'))).toBe('c-now');
  });

  it('changes nothing in the combined folder when nothing changed since', async () => {
    const {service, git, refs} = ready();
    refs.set(ref('W2', 'sent'), 'c-now');

    expect(await service.sendToCombined('w2')).toEqual({
      ok: true,
      conflicts: [],
      message: null,
    });
    expect(git.apply).not.toHaveBeenCalled();
    expect(git.restoreFiles).not.toHaveBeenCalled();
  });

  it('on a clash, puts back every file the send touched as it was, names the clashing ones, and keeps the version sent before', async () => {
    const {service, git, patches, changes, refs} = ready();
    refs.set(ref('W2', 'sent'), 'c-sent');
    patches.set('c-sent..c-now', 'since the last send');
    changes.set('c-sent..c-now', ['src/a.ts', 'src/b.ts']);
    git.apply.mockResolvedValue({
      ok: false,
      conflicts: ['src/a.ts'],
      message: 'error: patch failed: src/a.ts:3',
    });

    expect(await service.sendToCombined('w2')).toEqual({
      ok: false,
      conflicts: ['src/a.ts'],
      message: 'error: patch failed: src/a.ts:3',
    });

    expect(git.snapshot).toHaveBeenCalledWith(combined, expect.any(String));
    expect(git.restoreFiles).toHaveBeenCalledOnce();
    const [folder, commit, files] = git.restoreFiles.mock.calls[0] ?? [];
    expect([folder, commit, [...(files ?? [])].sort()]).toEqual([
      combined,
      'c-kept',
      ['src/a.ts', 'src/b.ts'],
    ]);
    const kept = git.snapshot.mock.calls.findIndex(([f]) => f === combined);
    expect(git.snapshot.mock.invocationCallOrder[kept]).toBeLessThan(
      firstCall(git.apply),
    );
    expect(refs.get(ref('W2', 'sent'))).toBe('c-sent');
  });

  it("refuses a work item whose folder is gone, or whose task's combined folder is", async () => {
    const gone = setup(task(), [item(3, null)]);
    await expect(gone.service.sendToCombined('w3')).rejects.toStrictEqual(
      new NoWorktreeError('W3'),
    );

    const noCombined = setup(task(), [item(2)], [folderOf(2)]);
    await expect(noCombined.service.sendToCombined('w2')).rejects.toStrictEqual(
      new NoWorktreeError('TUK-1'),
    );
    expect(noCombined.git.apply).not.toHaveBeenCalled();
  });
});

describe('updateFromWorkItem', () => {
  /** W1 started from `c-one-base` and is `c-one` now; W2 started from `c-base`. */
  const ready = (one = item(1)) => {
    const setUp = setup(task(), [one, item(2)]);
    setUp.refs.set(ref('W1', 'base'), 'c-one-base');
    setUp.refs.set(ref('W2', 'base'), 'c-base');
    setUp.now.set(folderOf(1), 'c-one');
    setUp.patches.set('c-one-base..c-one', "W1's changes");
    setUp.changes.set('c-one-base..c-one', ['a.ts', 'b.ts']);
    return setUp;
  };

  it("applies the other's changes to its folder, and counts them as where it started and what it sent", async () => {
    const {service, git, refs, locks} = ready();
    refs.set(ref('W2', 'sent'), 'c-sent');
    git.applyToCommit.mockImplementation((_, commit, patch) =>
      Promise.resolve(patch === "W1's changes" ? `${commit}+W1` : null),
    );

    expect(await service.updateFromWorkItem('w2', 1)).toEqual({
      ok: true,
      conflicts: [],
      message: null,
      files: ['a.ts', 'b.ts'],
    });

    expect(git.apply.mock.calls).toEqual([[folderOf(2), "W1's changes"]]);
    expect(refs.get(ref('W2', 'base'))).toBe('c-base+W1');
    expect(refs.get(ref('W2', 'sent'))).toBe('c-sent+W1');
    // W1 is only read.
    expect(refs.get(ref('W1', 'base'))).toBe('c-one-base');
    expect(git.resetHard).not.toHaveBeenCalled();
    expect(locks.run).toHaveBeenCalledWith(
      combinedLock('t1'),
      expect.any(Function),
    );
  });

  it("takes them from the other's last snapshot once its folder is gone, and leaves its refs where they can't be moved", async () => {
    const {service, git, refs} = ready(item(1, null));
    refs.set(ref('W1', 'snap/100-start'), 'c-old');
    refs.set(ref('W1', 'snap/200-end'), 'c-one');

    expect((await service.updateFromWorkItem('w2', 1)).files).toEqual([
      'a.ts',
      'b.ts',
    ]);

    expect(git.snapshot).not.toHaveBeenCalled();
    expect(git.apply.mock.calls).toEqual([[folderOf(2), "W1's changes"]]);
    expect(refs.get(ref('W2', 'base'))).toBe('c-base');
    expect(refs.has(ref('W2', 'sent'))).toBe(false);
  });

  it('moves only where it started when it never sent anything', async () => {
    const {service, git, refs} = ready();
    git.applyToCommit.mockImplementation((_, commit) =>
      Promise.resolve(`${commit}+W1`),
    );

    await service.updateFromWorkItem('w2', 1);

    expect(refs.get(ref('W2', 'base'))).toBe('c-base+W1');
    expect(refs.has(ref('W2', 'sent'))).toBe(false);
    expect(git.applyToCommit.mock.calls).toEqual([
      [project.path, 'c-base', "W1's changes"],
    ]);
  });

  it("brings nothing from one whose folder has no start kept, and doesn't diff it", async () => {
    const {service, git, refs} = ready();
    refs.delete(ref('W1', 'base'));

    expect(await service.updateFromWorkItem('w2', 1)).toEqual({
      ok: true,
      conflicts: [],
      message: null,
      files: [],
    });
    expect(git.patch).not.toHaveBeenCalled();
    expect(git.apply).not.toHaveBeenCalled();
  });

  it('names the files that clash', async () => {
    const {service, git} = ready();
    git.apply.mockResolvedValue({
      ok: false,
      conflicts: ['a.ts'],
      message: null,
    });

    expect(await service.updateFromWorkItem('w2', 1)).toEqual({
      ok: false,
      conflicts: ['a.ts'],
      message: null,
      files: ['a.ts', 'b.ts'],
    });
  });

  it('brings nothing from one that changed nothing, or never had a folder', async () => {
    const {service, git, patches} = ready();
    patches.delete('c-one-base..c-one');
    const nothing = {ok: true, conflicts: [], message: null, files: []};

    expect(await service.updateFromWorkItem('w2', 1)).toEqual(nothing);
    const {service: other, git: otherGit} = ready(item(1, null));

    expect(await other.updateFromWorkItem('w2', 1)).toEqual(nothing);
    expect(git.apply).not.toHaveBeenCalled();
    expect(otherGit.apply).not.toHaveBeenCalled();
  });

  it('refuses its own work item, and one the task lacks', async () => {
    const {service, git} = ready();

    await expect(service.updateFromWorkItem('w2', 2)).rejects.toStrictEqual(
      new OwnWorkItemError(2),
    );
    await expect(service.updateFromWorkItem('w2', 9)).rejects.toStrictEqual(
      new WorkItemNotFoundError(9),
    );
    expect(git.apply).not.toHaveBeenCalled();
  });
});

describe('updateFromCombined', () => {
  /** W2, with its folder, started from `c-base`; it is `c-mine` now, and combined `c-all`. */
  const ready = () => {
    const setUp = setup(task(), [item(2)]);
    setUp.refs.set(ref('W2', 'base'), 'c-base');
    setUp.now.set(folderOf(2), 'c-mine');
    setUp.now.set(combined, 'c-all');
    return setUp;
  };

  it('makes its folder the combined folder as it is, with its own changes put back on top', async () => {
    const {service, git, patches, refs, locks} = ready();
    patches.set('c-base..c-mine', 'my changes');

    expect(await service.updateFromCombined('w2')).toEqual({
      ok: true,
      conflicts: [],
      message: null,
    });

    expect(git.resetHard.mock.calls).toEqual([[folderOf(2), 'c-all']]);
    expect(git.apply.mock.calls).toEqual([[folderOf(2), 'my changes']]);
    expect(firstCall(git.resetHard)).toBeLessThan(firstCall(git.apply));
    // Never sent, all its changes are its own, counted from the combined folder.
    expect(refs.get(ref('W2', 'base'))).toBe('c-all');
    expect(refs.get(ref('W2', 'sent'))).toBe('c-all');
    expect(locks.run).toHaveBeenCalledWith(
      combinedLock('t1'),
      expect.any(Function),
    );
  });

  it('puts back only what it never sent, and counts its changes from the combined folder without what it sent', async () => {
    const {service, git, patches, refs} = ready();
    refs.set(ref('W2', 'sent'), 'c-sent');
    patches.set('c-base..c-mine', 'everything mine');
    patches.set('c-sent..c-mine', 'never sent');
    patches.set('c-base..c-sent', 'what I sent');
    git.applyToCommit.mockImplementation((_, commit, patch, options) =>
      Promise.resolve(
        commit === 'c-all' && patch === 'what I sent' && options?.reverse
          ? 'c-all-without-mine'
          : null,
      ),
    );

    await service.updateFromCombined('w2');

    expect(git.apply.mock.calls).toEqual([[folderOf(2), 'never sent']]);
    expect(refs.get(ref('W2', 'base'))).toBe('c-all-without-mine');
    expect(refs.get(ref('W2', 'sent'))).toBe('c-all');
  });

  it("counts its changes from the combined folder as it is when what it sent can't be taken out cleanly", async () => {
    const {service, git, patches, refs} = ready();
    refs.set(ref('W2', 'sent'), 'c-sent');
    patches.set('c-base..c-sent', 'what I sent');
    git.applyToCommit.mockResolvedValue(null);

    await service.updateFromCombined('w2');

    expect(refs.get(ref('W2', 'base'))).toBe('c-all');
  });

  it('names the files where its own changes clash with the combined folder', async () => {
    const {service, git, patches} = ready();
    patches.set('c-base..c-mine', 'my changes');
    git.apply.mockResolvedValue({
      ok: false,
      conflicts: ['src/a.ts'],
      message: null,
    });

    expect(await service.updateFromCombined('w2')).toEqual({
      ok: false,
      conflicts: ['src/a.ts'],
      message: null,
    });
  });

  it('refuses a work item whose folder is gone', async () => {
    const {service, git} = setup(task(), [item(3, null)]);

    await expect(service.updateFromCombined('w3')).rejects.toStrictEqual(
      new NoWorktreeError('W3'),
    );
    expect(git.resetHard).not.toHaveBeenCalled();
  });
});

describe('leftovers', () => {
  const none: Leftovers = {uncommitted: [], commitsOnNoBranch: 0, unsent: []};

  it('finds nothing to lose once the combined folder is gone', async () => {
    for (const setUp of [
      setup(task({worktreePath: null}), [item(2)], [folderOf(2)]),
      setup(task(), [item(2)], [folderOf(2)]),
    ]) {
      expect(await setUp.service.leftovers('t1')).toEqual(none);
      expect(setUp.git.changedPaths).not.toHaveBeenCalled();
    }
  });

  it("names the changed files in the combined folder that the project's folder doesn't have the same", async () => {
    const {service, changedPaths} = setup();
    changedPaths.set(combined, [
      {path: 'src/a.ts', status: ' M'},
      {path: 'src/same.ts', status: ' M'},
      {path: 'src/new.ts', status: '??'},
      {path: 'old.ts', status: ' D'},
      {path: 'gone.ts', status: 'D '},
    ]);
    disk.files.set(join(combined, 'src', 'a.ts'), 'two');
    disk.files.set(join(repo, 'src', 'a.ts'), 'one');
    disk.files.set(join(combined, 'src', 'same.ts'), 'handed over');
    disk.files.set(join(repo, 'src', 'same.ts'), 'handed over');
    disk.files.set(join(combined, 'src', 'new.ts'), 'new');
    disk.files.set(join(repo, 'old.ts'), 'still here');

    expect((await service.leftovers('t1')).uncommitted).toEqual([
      'src/a.ts',
      'src/new.ts',
      'old.ts (deleted)',
    ]);
  });

  it('counts the commits in the combined folder that no branch has', async () => {
    const {service, git, heads, setNoBranch} = setup();
    heads.set(combined, 'c-tip');
    setNoBranch(2);

    expect((await service.leftovers('t1')).commitsOnNoBranch).toBe(2);
    expect(git.commitsOnNoBranch).toHaveBeenCalledWith(combined, 'c-tip');
  });

  it('names the files each work item changed in its folder and never sent', async () => {
    const {service, refs, now, changes, locks} = setup(task(), [
      item(2),
      item(3, null),
      item(4),
      item(5),
    ]);
    refs.set(ref('W2', 'base'), 'c-base2');
    refs.set(ref('W2', 'sent'), 'c-sent2');
    now.set(folderOf(2), 'c-now2');
    changes.set('c-base2..c-now2', ['src/a.ts', 'src/b.ts']);
    changes.set('c-sent2..c-now2', ['src/b.ts']);
    refs.set(ref('W4', 'base'), 'c-base4');
    now.set(folderOf(4), 'c-now4');
    changes.set('c-base4..c-now4', ['docs/x.md']);
    refs.set(ref('W5', 'base'), 'c-base5');
    refs.set(ref('W5', 'sent'), 'c-now5');
    now.set(folderOf(5), 'c-now5');

    expect(await service.leftovers('t1')).toEqual({
      uncommitted: [],
      commitsOnNoBranch: 0,
      unsent: [
        {number: 2, files: ['src/b.ts']},
        {number: 4, files: ['docs/x.md']},
      ],
    });
    expect(locks.run).toHaveBeenCalledWith(
      combinedLock('t1'),
      expect.any(Function),
    );
  });
});

describe('removing folders', () => {
  it('takes what a work item sent back out of the combined folder, then removes its folder and its refs', async () => {
    const {service, git, refs, patches, items} = setup(task(), [item(2)]);
    refs.set(ref('W2', 'base'), 'c-base');
    refs.set(ref('W2', 'sent'), 'c-sent');
    refs.set(ref('W3', 'base'), 'c-other');
    patches.set('c-base..c-sent', 'what it sent');

    await service.removeItemFolder('w2', {takeOut: true});

    expect(git.apply.mock.calls).toEqual([
      [combined, 'what it sent', {reverse: true}],
    ]);
    expect(git.removeWorktree.mock.calls).toEqual([[repo, folderOf(2)]]);
    expect([...refs.keys()]).toEqual([ref('W3', 'base')]);
    expect(items()[0]?.worktreePath).toBeNull();
    expect(firstCall(git.apply)).toBeLessThan(firstCall(git.removeWorktree));
  });

  it('leaves the combined folder as it is without takeOut, or when the work item never sent anything', async () => {
    const kept = setup(task(), [item(2)]);
    kept.refs.set(ref('W2', 'sent'), 'c-sent');
    await kept.service.removeItemFolder('w2', {takeOut: false});
    expect(kept.git.apply).not.toHaveBeenCalled();
    expect(kept.git.removeWorktree).toHaveBeenCalledWith(repo, folderOf(2));

    const unsent = setup(task(), [item(2)]);
    await unsent.service.removeItemFolder('w2', {takeOut: true});
    expect(unsent.git.apply).not.toHaveBeenCalled();
  });

  it('removes every folder of the task, keeping how each was last so its diffs can still be read', async () => {
    const {service, git, refs, now, patches, tasks, items} = setup(task(), [
      item(2),
      item(3, null),
    ]);
    refs.set(ref('W2', 'base'), 'c-base');
    refs.set(ref('combined', 'base'), 'c-start');
    now.set(folderOf(2), 'c-w2-last');
    now.set(combined, 'c-combined-last');
    patches.set('c-base..c-w2-last', 'what W2 changed');
    patches.set('c-start..c-combined-last', 'what the task changed');

    await service.removeAll('t1', {forget: false});

    expect(git.removeWorktree.mock.calls).toEqual([
      [repo, folderOf(2)],
      [repo, combined],
    ]);
    // Each one is kept, under its own snapshots, before it goes.
    for (const [at, [folder, owner]] of [
      [folderOf(2), 'W2'],
      [combined, 'combined'],
    ].entries()) {
      const snap = git.snapshot.mock.calls.findIndex(([f]) => f === folder);
      expect(git.snapshot.mock.calls[snap]?.[1]).toMatch(
        new RegExp(`^refs/tukod/TUK-1/${owner}/snap/`),
      );
      expect(git.snapshot.mock.invocationCallOrder[snap]).toBeLessThan(
        git.removeWorktree.mock.invocationCallOrder[at] ?? Number.NaN,
      );
    }
    expect(tasks()[0]?.worktreePath).toBeNull();
    expect(items().map(i => i.worktreePath)).toEqual([null, null]);
    expect(await service.itemDiff('w2')).toEqual({
      patch: 'what W2 changed',
      live: false,
      base: {branch: null, commit: 'c-base'},
      binaries: [],
    });
    expect(await service.taskDiff('t1')).toEqual({
      patch: 'what the task changed',
      live: false,
      base: {branch: 'dev', commit: 'c-start'},
      binaries: [],
    });
  });

  it('says where each diff starts, the task at its branch, and the sizes of the binary files it changes', async () => {
    const {service, refs, now, patches, binaries} = setup(task(), [item(2)]);
    refs.set(ref('W2', 'base'), 'c-base');
    refs.set(ref('combined', 'base'), 'c-start');
    now.set(folderOf(2), 'c-w2');
    now.set(combined, 'c-combined');
    patches.set('c-base..c-w2', 'W2 diff');
    patches.set('c-start..c-combined', 'task diff');
    const logo = {path: 'logo.png', before: 300, after: 512};
    binaries.set('c-base..c-w2', [logo]);
    binaries.set('c-start..c-combined', [
      logo,
      {path: 'old.bin', before: 40, after: null},
    ]);

    expect(await service.itemDiff('w2')).toEqual({
      patch: 'W2 diff',
      live: true,
      base: {branch: null, commit: 'c-base'},
      binaries: [logo],
    });
    expect(await service.taskDiff('t1')).toEqual({
      patch: 'task diff',
      live: true,
      base: {branch: 'dev', commit: 'c-start'},
      binaries: [logo, {path: 'old.bin', before: 40, after: null}],
    });
  });

  it("with forget, drops the task's refs too, and only its own", async () => {
    const {service, git, refs} = setup(task(), [item(2)]);
    refs.set(ref('W2', 'base'), 'c-base');
    refs.set(ref('combined', 'base'), 'c-start');
    refs.set('refs/tukod/TUK-2/W1/base', 'c-elsewhere');

    await service.removeAll('t1', {forget: true});

    expect(git.snapshot).not.toHaveBeenCalled();
    expect(git.removeWorktree.mock.calls).toEqual([
      [repo, folderOf(2)],
      [repo, combined],
    ]);
    expect([...refs.keys()]).toEqual(['refs/tukod/TUK-2/W1/base']);
    expect(await service.itemDiff('w2')).toEqual({
      patch: '',
      live: false,
      base: null,
      binaries: [],
    });
  });
});

describe('a task that is gone', () => {
  it('is refused, with nothing done to any folder', async () => {
    const {service, git} = setup(task(), [
      {...item(2), id: 'w-lost', taskId: 'nope'},
    ]);

    for (const call of [
      () => service.removeAll('nope', {forget: true}),
      () => service.leftovers('nope'),
      () => service.taskDiff('nope'),
      () => service.makeItemFolder('w-lost'),
      () => service.sendToCombined('w-lost'),
    ]) {
      await expect(call()).rejects.toStrictEqual(new TaskNotFoundError('nope'));
    }
    expect(git.removeWorktree).not.toHaveBeenCalled();
    expect(git.addWorktree).not.toHaveBeenCalled();
    expect(git.apply).not.toHaveBeenCalled();
  });
});
