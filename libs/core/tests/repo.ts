// A git repo of its own in the system's temp folder, for tests that make
// tasks: each task gets a worktree of it.
import {execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

export interface TestRepo {
  /** The folder it is all in. */
  dir: string;
  /** The repo, with one commit on `dev`. */
  repo: string;
  /** Where tasks' worktrees go. */
  worktreeRoot: string;
  /** Deletes all of it. */
  remove(): void;
}

/** Runs git in `folder`, and gives what it printed, trimmed. */
export function git(folder: string, ...args: string[]): string {
  return execFileSync('git', ['-C', folder, ...args], {
    encoding: 'utf8',
    stdio: 'pipe',
  }).trim();
}

/** A new repo on `dev` with one commit, and a folder for worktrees beside it. */
export function makeRepo(prefix = 'tukod-'): TestRepo {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  const repo = join(dir, 'app');
  execFileSync('git', ['init', '--quiet', '--initial-branch', 'dev', repo]);
  git(repo, 'config', 'user.name', 'Test');
  git(repo, 'config', 'user.email', 'test@example.com');
  git(repo, 'config', 'commit.gpgsign', 'false');
  // Files come out of a worktree as they went in, on every machine.
  git(repo, 'config', 'core.autocrlf', 'false');
  writeFileSync(join(repo, 'README.md'), '# app\n');
  git(repo, 'add', '--all');
  git(repo, 'commit', '--quiet', '-m', 'start');
  return {
    dir,
    repo,
    worktreeRoot: join(dir, 'worktrees'),
    remove: () =>
      rmSync(dir, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 100,
      }),
  };
}
