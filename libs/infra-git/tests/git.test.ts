import {execFileSync} from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vite-plus/test';
import {Git} from '../src/index';

let dir: string;
const git = new Git();

/** Runs git in `folder` to set a repo up, the way a person would. */
function run(folder: string, ...args: string[]): void {
  execFileSync(
    'git',
    [
      '-C',
      folder,
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      ...args,
    ],
    {stdio: 'pipe'},
  );
}

/** A repo with one commit on `main`, and the given branches. */
function repo(name: string, branches: string[] = []): string {
  const folder = join(dir, name);
  run(dir, 'init', '--quiet', '--initial-branch', 'main', folder);
  run(folder, 'commit', '--quiet', '--allow-empty', '-m', 'start');
  for (const branch of branches) run(folder, 'branch', branch);
  return folder;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tukod-git-'));
});

afterEach(() => {
  rmSync(dir, {recursive: true, force: true});
});

describe('getRepoRoot', () => {
  it("gives the repo's top folder, from the top or from inside it", async () => {
    const folder = repo('app');
    mkdirSync(join(folder, 'src', 'lib'), {recursive: true});

    expect(await git.getRepoRoot(folder)).toBe(folder);
    expect(await git.getRepoRoot(join(folder, 'src', 'lib'))).toBe(folder);
  });

  it('gives null for a folder in no repo, or one that does not exist', async () => {
    expect(await git.getRepoRoot(dir)).toBeNull();
    expect(await git.getRepoRoot(join(dir, 'missing'))).toBeNull();
  });
});

describe('listBranches', () => {
  it("lists the repo's local branches by name", async () => {
    const folder = repo('app', ['dev', 'feat/0001-login']);

    expect(await git.listBranches(folder)).toEqual([
      'dev',
      'feat/0001-login',
      'main',
    ]);
  });
});

describe('createRepo', () => {
  it('creates the folder as a new repo on the given branch', async () => {
    const folder = join(dir, 'new', 'app');

    expect(await git.createRepo(folder, 'dev')).toBe(folder);

    expect(await git.getRepoRoot(folder)).toBe(folder);
    run(folder, 'commit', '--quiet', '--allow-empty', '-m', 'start');
    expect(await git.listBranches(folder)).toEqual(['dev']);
  });

  it("creates it on git's own default branch when none is given", async () => {
    const folder = join(dir, 'plain');

    expect(await git.createRepo(folder)).toBe(folder);

    expect(await git.currentBranch(folder)).toBe(defaultBranch());
  });
});

describe('currentBranch', () => {
  it('gives the branch the repo is on, even before its first commit', async () => {
    const folder = repo('app', ['dev']);
    run(folder, 'switch', '--quiet', 'dev');
    const fresh = join(dir, 'fresh');
    run(dir, 'init', '--quiet', '--initial-branch', 'trunk', fresh);

    expect(await git.currentBranch(folder)).toBe('dev');
    expect(await git.currentBranch(fresh)).toBe('trunk');
  });

  it('gives null when the repo is on no branch', async () => {
    const folder = repo('app');
    run(folder, 'switch', '--quiet', '--detach', 'main');

    expect(await git.currentBranch(folder)).toBeNull();
  });
});

/** git's own default branch here: init.defaultBranch, else master. */
function defaultBranch(): string {
  try {
    return out(dir, 'config', '--get', 'init.defaultBranch');
  } catch {
    return 'master';
  }
}

/** What `git` prints in `folder`, for checking what happened. */
function out(folder: string, ...args: string[]): string {
  return execFileSync('git', ['-C', folder, ...args], {
    encoding: 'utf8',
  }).trim();
}

/** A repo whose own user commits, as tukod's commits use the repo's user. */
function repoWithUser(name: string): string {
  const folder = repo(name, ['dev']);
  run(folder, 'config', 'user.name', 'Test');
  run(folder, 'config', 'user.email', 'test@example.com');
  // Files keep their line endings, whatever this machine's git does.
  run(folder, 'config', 'core.autocrlf', 'false');
  return folder;
}

/** Commits everything in `folder`, the way a person would. */
function commit(folder: string, message: string): void {
  run(folder, 'add', '--all');
  run(folder, 'commit', '--quiet', '-m', message);
}

describe('worktrees', () => {
  it('makes a copy of the repo at the tip of a branch, outside it, on no branch of its own', async () => {
    const folder = repoWithUser('app');
    writeFileSync(join(folder, 'a.txt'), 'one');
    commit(folder, 'Add a');
    run(folder, 'branch', '--force', 'dev');
    const path = join(dir, 'worktrees', 'APP', 'APP-1');

    await git.addWorktree(folder, path, 'dev');

    expect(readFileSync(join(path, 'a.txt'), 'utf8')).toBe('one');
    expect(out(path, 'branch', '--show-current')).toBe('');
    expect(out(path, 'rev-parse', 'HEAD')).toBe(
      out(folder, 'rev-parse', 'dev'),
    );
    expect(await git.getRepoRoot(path)).toBe(path);
    // The folder it came from stays where it was.
    expect(out(folder, 'branch', '--show-current')).toBe('main');
  });

  it("keeps a branch made in the worktree, with its commits, once it's removed", async () => {
    const folder = repoWithUser('app');
    const path = join(dir, 'worktrees', 'APP', 'APP-1');
    await git.addWorktree(folder, path, 'dev');
    run(path, 'checkout', '--quiet', '-b', 'feat/x');
    writeFileSync(join(path, 'b.txt'), 'two');
    commit(path, 'Add b');

    await git.removeWorktree(folder, path);

    expect(existsSync(path)).toBe(false);
    expect(out(folder, 'worktree', 'list')).not.toContain('APP-1');
    expect(await git.listBranches(folder)).toContain('feat/x');
    expect(out(folder, 'show', 'feat/x:b.txt')).toBe('two');
  });

  it('refuses a start that does not exist, making no worktree', async () => {
    const folder = repoWithUser('app');
    const path = join(dir, 'worktrees', 'APP', 'APP-1');

    await expect(git.addWorktree(folder, path, 'nope')).rejects.toBeInstanceOf(
      Error,
    );
    expect(existsSync(path)).toBe(false);
  });
});

describe('item worktrees', () => {
  it('leaves big files out of a worktree, keeping the rest and the repo whole', async () => {
    const folder = repoWithUser('app');
    mkdirSync(join(folder, 'media'));
    mkdirSync(join(folder, 'src'));
    writeFileSync(join(folder, 'media', 'clip [1].bin'), Buffer.alloc(5000));
    writeFileSync(join(folder, 'src', 'a.ts'), 'one');
    commit(folder, 'Add files');
    const path = join(dir, 'worktrees', 'APP', 'APP-1', 'W1');

    const big = await git.filesOver(folder, 'HEAD', 1000);
    await git.addWorktree(folder, path, 'HEAD', {leaveOut: big});

    expect(big).toEqual(['media/clip [1].bin']);
    expect(existsSync(join(path, 'media', 'clip [1].bin'))).toBe(false);
    expect(readFileSync(join(path, 'src', 'a.ts'), 'utf8')).toBe('one');
    expect(await git.changedPaths(path)).toEqual([]);
    // The folder it came from keeps everything, and no sparse checkout.
    expect(existsSync(join(folder, 'media', 'clip [1].bin'))).toBe(true);
    expect(() => out(folder, 'config', '--get', 'core.sparseCheckout')).toThrow(
      /Command failed/,
    );
  });

  it("lists the repo's ignored .env files, not ones inside ignored folders", async () => {
    const folder = repoWithUser('app');
    writeFileSync(
      join(folder, '.gitignore'),
      '.env*\nnode_modules/\n!.env.example\n',
    );
    writeFileSync(join(folder, '.env.example'), 'KEY=');
    commit(folder, 'Ignore env');
    mkdirSync(join(folder, 'apps', 'web'), {recursive: true});
    mkdirSync(join(folder, 'node_modules', 'x'), {recursive: true});
    writeFileSync(join(folder, '.env'), 'KEY=1');
    writeFileSync(join(folder, 'apps', 'web', '.env.local'), 'KEY=2');
    writeFileSync(join(folder, 'node_modules', 'x', '.env'), 'KEY=3');
    writeFileSync(join(folder, 'notes.txt'), 'not ignored');

    expect((await git.ignoredEnvFiles(folder)).sort()).toEqual([
      '.env',
      'apps/web/.env.local',
    ]);
  });
});

describe('snapshots', () => {
  it('saves the folder as it is under a ref, on no branch, changing nothing in it', async () => {
    const folder = repoWithUser('app');
    writeFileSync(join(folder, 'a.txt'), 'one');
    writeFileSync(join(folder, 'gone.txt'), 'bye');
    commit(folder, 'Add a');
    writeFileSync(join(folder, 'a.txt'), 'two');
    writeFileSync(join(folder, 'new.txt'), 'new');
    rmSync(join(folder, 'gone.txt'));
    const before = out(folder, 'status', '--porcelain');

    const snap = await git.snapshot(folder, 'refs/tukod/APP-1/W1/snap/1');

    expect(await git.resolveRef(folder, 'refs/tukod/APP-1/W1/snap/1')).toBe(
      snap,
    );
    expect(out(folder, 'show', `${snap}:a.txt`)).toBe('two');
    expect(out(folder, 'show', `${snap}:new.txt`)).toBe('new');
    expect(() => out(folder, 'show', `${snap}:gone.txt`)).toThrow(
      /Command failed/,
    );
    expect(out(folder, 'rev-parse', `${snap}^`)).toBe(
      out(folder, 'rev-parse', 'HEAD'),
    );
    expect(out(folder, 'status', '--porcelain')).toBe(before);
    expect(await git.branchesContaining(folder, snap)).toEqual([]);
  });

  it('keeps the files a sparse checkout leaves out as they are', async () => {
    const folder = repoWithUser('app');
    writeFileSync(join(folder, 'big.bin'), Buffer.alloc(5000));
    writeFileSync(join(folder, 'a.txt'), 'one');
    commit(folder, 'Add files');
    const path = join(dir, 'W1');
    await git.addWorktree(folder, path, 'HEAD', {leaveOut: ['big.bin']});
    writeFileSync(join(path, 'a.txt'), 'two');

    const snap = await git.snapshot(path, 'refs/tukod/APP-1/W1/snap/1');

    expect(await git.changedBetween(folder, 'HEAD', snap)).toEqual(['a.txt']);
  });

  it('lists and deletes refs under a prefix, leaving the rest', async () => {
    const folder = repoWithUser('app');
    await git.snapshot(folder, 'refs/tukod/APP-1/W1/snap/1');
    await git.snapshot(folder, 'refs/tukod/APP-1/W2/snap/1');
    await git.snapshot(folder, 'refs/tukod/APP-2/W1/snap/1');

    expect(await git.listRefs(folder, 'refs/tukod/APP-1/')).toEqual([
      'refs/tukod/APP-1/W1/snap/1',
      'refs/tukod/APP-1/W2/snap/1',
    ]);
    await git.deleteRefs(folder, 'refs/tukod/APP-1/');
    expect(await git.listRefs(folder, 'refs/tukod/')).toEqual([
      'refs/tukod/APP-2/W1/snap/1',
    ]);
    expect(
      await git.resolveRef(folder, 'refs/tukod/APP-1/W1/snap/1'),
    ).toBeNull();
  });
});

describe('patches', () => {
  it('diffs two commits, or a commit and the folder now', async () => {
    const folder = repoWithUser('app');
    writeFileSync(join(folder, 'a.txt'), 'one\n');
    commit(folder, 'Add a');
    writeFileSync(join(folder, 'a.txt'), 'two\n');
    const snap = await git.snapshot(folder, 'refs/tukod/x');

    const between = await git.diff(folder, 'HEAD', snap);
    const now = await git.diff(folder, 'HEAD');

    expect(between).toContain('-one\n+two');
    expect(between).toContain('a/a.txt');
    expect(now).toBe(between);
  });

  it('gives the sizes of the binary files that changed, before and after, none for one that was not there', async () => {
    const folder = repoWithUser('app');
    writeFileSync(join(folder, 'logo.png'), Buffer.alloc(300, 0));
    writeFileSync(join(folder, 'old.bin'), Buffer.alloc(40, 0));
    writeFileSync(join(folder, 'notes.txt'), 'one\n');
    commit(folder, 'Start');
    writeFileSync(join(folder, 'logo.png'), Buffer.alloc(512, 0));
    writeFileSync(join(folder, 'new.bin'), Buffer.alloc(20, 0));
    rmSync(join(folder, 'old.bin'));
    writeFileSync(join(folder, 'notes.txt'), 'two\n');
    const snap = await git.snapshot(folder, 'refs/tukod/x');

    expect(await git.binarySizes(folder, 'HEAD', snap)).toEqual([
      {path: 'logo.png', before: 300, after: 512},
      {path: 'new.bin', before: null, after: 20},
      {path: 'old.bin', before: 40, after: null},
    ]);
    expect(await git.binarySizes(folder, snap, snap)).toEqual([]);
  });

  it("applies an item's change to another folder, and takes it back out", async () => {
    const folder = repoWithUser('app');
    writeFileSync(join(folder, 'a.txt'), 'one\n');
    commit(folder, 'Add a');
    const base = await git.head(folder);
    const item = join(dir, 'W1');
    const combined = join(dir, 'combined');
    await git.addWorktree(folder, item, base);
    await git.addWorktree(folder, combined, base);
    writeFileSync(join(item, 'a.txt'), 'two\n');
    writeFileSync(join(item, 'b.bin'), Buffer.from([0, 1, 2, 255]));
    const sent = await git.snapshot(item, 'refs/tukod/W1/sent');

    const patch = await git.patch(folder, base, sent);
    const applied = await git.apply(combined, patch);

    expect(applied).toEqual({ok: true, conflicts: [], message: null});
    expect(readFileSync(join(combined, 'a.txt'), 'utf8')).toBe('two\n');
    expect([...readFileSync(join(combined, 'b.bin'))]).toEqual([0, 1, 2, 255]);
    // The index is as it was: nothing is staged.
    expect(out(combined, 'diff', '--cached', '--name-only')).toBe('');

    const back = await git.apply(combined, patch, {reverse: true});
    expect(back.ok).toBe(true);
    expect(readFileSync(join(combined, 'a.txt'), 'utf8')).toBe('one\n');
    expect(existsSync(join(combined, 'b.bin'))).toBe(false);
  });

  it('merges a change three ways when the folder moved on, and says where it conflicts', async () => {
    const folder = repoWithUser('app');
    writeFileSync(join(folder, 'a.txt'), 'one\ntwo\nthree\nfour\nfive\nsix\n');
    writeFileSync(join(folder, 'c.txt'), 'same\n');
    commit(folder, 'Add files');
    const base = await git.head(folder);
    const item = join(dir, 'W1');
    const combined = join(dir, 'combined');
    await git.addWorktree(folder, item, base);
    await git.addWorktree(folder, combined, base);
    writeFileSync(join(item, 'a.txt'), 'ONE\ntwo\nthree\nfour\nfive\nsix\n');
    writeFileSync(join(item, 'c.txt'), 'mine\n');
    const sent = await git.snapshot(item, 'refs/tukod/W1/sent');
    // Another item changed the end of a.txt and all of c.txt meanwhile.
    writeFileSync(
      join(combined, 'a.txt'),
      'one\ntwo\nthree\nfour\nfive\nSIX\n',
    );
    writeFileSync(join(combined, 'c.txt'), 'theirs\n');

    const result = await git.apply(
      combined,
      await git.patch(folder, base, sent),
    );

    expect(result.ok).toBe(false);
    expect(result.conflicts).toEqual(['c.txt']);
    expect(readFileSync(join(combined, 'a.txt'), 'utf8')).toBe(
      'ONE\ntwo\nthree\nfour\nfive\nSIX\n',
    );
    expect(readFileSync(join(combined, 'c.txt'), 'utf8')).toContain('<<<<<<<');
    expect(out(combined, 'diff', '--cached', '--name-only')).toBe('');
  });

  it('lists what differs from HEAD in a folder: changed, new and deleted', async () => {
    const folder = repoWithUser('app');
    writeFileSync(join(folder, 'a.txt'), 'one');
    writeFileSync(join(folder, 'gone.txt'), 'bye');
    commit(folder, 'Add files');
    writeFileSync(join(folder, 'a.txt'), 'two');
    mkdirSync(join(folder, 'src'));
    writeFileSync(join(folder, 'src', 'new file.ts'), 'x');
    rmSync(join(folder, 'gone.txt'));

    expect(
      (await git.changedPaths(folder)).sort((a, b) =>
        a.path.localeCompare(b.path),
      ),
    ).toEqual([
      {path: 'a.txt', status: ' M'},
      {path: 'gone.txt', status: ' D'},
      {path: 'src/new file.ts', status: '??'},
    ]);
  });
});
