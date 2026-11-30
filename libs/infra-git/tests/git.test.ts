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
