import {execFileSync} from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vite-plus/test';
import {Git, MergeConflictError} from '../src/index';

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
});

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
  return folder;
}

describe('branches and worktrees', () => {
  it('makes a branch from another, once', async () => {
    const folder = repoWithUser('app');

    await git.createBranch(folder, 'tukod/APP-1', 'dev');
    await git.createBranch(folder, 'tukod/APP-1', 'main');

    expect(await git.listBranches(folder)).toEqual([
      'dev',
      'main',
      'tukod/APP-1',
    ]);
    expect(out(folder, 'rev-parse', 'tukod/APP-1')).toBe(
      out(folder, 'rev-parse', 'dev'),
    );
  });

  it('checks a branch out in a worktree outside the repo, and removes it', async () => {
    const folder = repoWithUser('app');
    const path = join(dir, 'worktrees', 'APP', 'APP-1');
    await git.createBranch(folder, 'tukod/APP-1', 'dev');

    await git.addWorktree(folder, path, 'tukod/APP-1');

    expect(out(path, 'branch', '--show-current')).toBe('tukod/APP-1');
    expect(await git.getRepoRoot(path)).toBe(path);

    await git.removeWorktree(folder, path);
    expect(out(folder, 'worktree', 'list')).not.toContain('APP-1');
    expect(await git.listBranches(folder)).toContain('tukod/APP-1');
  });
});

describe('commitAll', () => {
  it('commits every change, new files too, and says when there was nothing', async () => {
    const folder = repoWithUser('app');
    writeFileSync(join(folder, 'a.txt'), 'one');

    expect(await git.commitAll(folder, 'Add a')).toBe(true);
    expect(await git.commitAll(folder, 'Nothing')).toBe(false);

    expect(out(folder, 'log', '-1', '--format=%s')).toBe('Add a');
    expect(out(folder, 'status', '--porcelain')).toBe('');
  });
});

describe('merge', () => {
  it('merges a branch into the one checked out, with a merge commit', async () => {
    const folder = repoWithUser('app');
    run(folder, 'checkout', '--quiet', 'dev');
    await git.createBranch(folder, 'item', 'dev');
    const path = join(dir, 'wt-item');
    await git.addWorktree(folder, path, 'item');
    writeFileSync(join(path, 'b.txt'), 'two');
    await git.commitAll(path, 'Add b');

    await git.merge(folder, 'item');

    expect(out(folder, 'show', 'HEAD:b.txt')).toBe('two');
    expect(out(folder, 'log', '-1', '--format=%P').split(' ')).toHaveLength(2);
  });

  it('aborts a merge that conflicts, and leaves the branch as it was', async () => {
    const folder = repoWithUser('app');
    run(folder, 'checkout', '--quiet', 'dev');
    writeFileSync(join(folder, 'c.txt'), 'base');
    await git.commitAll(folder, 'Add c');
    await git.createBranch(folder, 'item', 'dev');
    const path = join(dir, 'wt-item');
    await git.addWorktree(folder, path, 'item');
    writeFileSync(join(path, 'c.txt'), 'theirs');
    await git.commitAll(path, 'Change c there');
    writeFileSync(join(folder, 'c.txt'), 'ours');
    await git.commitAll(folder, 'Change c here');
    const before = out(folder, 'rev-parse', 'HEAD');

    await expect(git.merge(folder, 'item')).rejects.toStrictEqual(
      new MergeConflictError('item', 'dev'),
    );

    expect(out(folder, 'rev-parse', 'HEAD')).toBe(before);
    expect(out(folder, 'status', '--porcelain')).toBe('');
    expect(readFileSync(join(folder, 'c.txt'), 'utf8')).toBe('ours');
  });
});
