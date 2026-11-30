import {execFile} from 'node:child_process';
import {mkdir} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {promisify} from 'node:util';

const execFileAsync = promisify(execFile);

/** Git's exit code for a fatal error, like a folder that isn't in a repo. */
const FATAL = 128;

/** Runs the `git` on the PATH. Every folder it gives back is a full path. */
export class Git {
  /** The top folder of the repo `folder` is in, or `null` if it's in none. */
  async getRepoRoot(folder: string): Promise<string | null> {
    try {
      return resolve(
        (await gitIn(folder, 'rev-parse', '--show-toplevel')).trim(),
      );
    } catch (error) {
      if (exitCode(error) === FATAL) return null;
      throw error;
    }
  }

  /** The repo's local branches, by name. */
  async listBranches(repo: string): Promise<string[]> {
    const out = await gitIn(
      repo,
      'for-each-ref',
      '--format=%(refname:short)',
      'refs/heads',
    );
    return out.split('\n').filter(line => line !== '');
  }

  /**
   * The branch the repo is on, even before its first commit; null when it is
   * on no branch.
   */
  async currentBranch(repo: string): Promise<string | null> {
    try {
      const out = await gitIn(
        repo,
        'symbolic-ref',
        '--quiet',
        '--short',
        'HEAD',
      );
      return out.trim() || null;
    } catch {
      return null;
    }
  }

  /**
   * Makes `folder` a new repo, creating the folder if it's missing: on
   * `branch`, or on git's own default (init.defaultBranch) without one. The
   * branch only shows in `listBranches()` after the first commit. Returns the
   * repo's top folder.
   */
  async createRepo(folder: string, branch?: string): Promise<string> {
    await execFileAsync('git', [
      'init',
      '--quiet',
      ...(branch === undefined ? [] : ['--initial-branch', branch]),
      resolve(folder),
    ]);
    return resolve(folder);
  }

  /**
   * Makes a worktree at `path`, outside the repo's own folder: a copy of the
   * repo at the tip of `from`, on no branch of its own. Its parent folders
   * are made if they're missing.
   */
  async addWorktree(repo: string, path: string, from: string): Promise<void> {
    await mkdir(dirname(resolve(path)), {recursive: true});
    await gitIn(
      repo,
      'worktree',
      'add',
      '--quiet',
      '--detach',
      resolve(path),
      from,
    );
  }

  /**
   * Removes the worktree at `path`, changes and all. Branches made in it
   * stay, with their commits: they are the repo's.
   */
  async removeWorktree(repo: string, path: string): Promise<void> {
    await gitIn(repo, 'worktree', 'remove', '--force', resolve(path));
  }
}

/** Runs git in `folder` and gives back what it printed. */
async function gitIn(folder: string, ...args: string[]): Promise<string> {
  const {stdout} = await execFileAsync('git', ['-C', resolve(folder), ...args]);
  return stdout;
}

function exitCode(error: unknown): number | null {
  return error instanceof Error &&
    'code' in error &&
    typeof error.code === 'number'
    ? error.code
    : null;
}
