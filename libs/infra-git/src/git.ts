import {execFile} from 'node:child_process';
import {mkdir} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {promisify} from 'node:util';

const execFileAsync = promisify(execFile);

/** Git's exit code for a fatal error, like a folder that isn't in a repo. */
const FATAL = 128;

/** A merge stopped on conflicting changes. It was aborted, so nothing changed. */
export class MergeConflictError extends Error {
  override readonly name = 'MergeConflictError';

  constructor(
    readonly branch: string,
    readonly into: string,
  ) {
    super(`Merging ${branch} into ${into} conflicts, so it was not merged.`);
  }
}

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
   * Makes `folder` a new repo on `branch`, creating the folder if it's missing.
   * The branch only shows in `listBranches()` after the first commit. Returns the
   * repo's top folder.
   */
  async createRepo(folder: string, branch: string): Promise<string> {
    await execFileAsync('git', [
      'init',
      '--quiet',
      '--initial-branch',
      branch,
      resolve(folder),
    ]);
    return resolve(folder);
  }

  /** Makes `branch` at the tip of `from`. Nothing happens if it already exists. */
  async createBranch(
    repo: string,
    branch: string,
    from: string,
  ): Promise<void> {
    if ((await this.listBranches(repo)).includes(branch)) return;
    await gitIn(repo, 'branch', branch, from);
  }

  /**
   * Checks `branch` out in a new worktree at `path`, outside the repo's own
   * folder. Its parent folders are made if they're missing.
   */
  async addWorktree(repo: string, path: string, branch: string): Promise<void> {
    await mkdir(dirname(resolve(path)), {recursive: true});
    await gitIn(repo, 'worktree', 'add', '--quiet', resolve(path), branch);
  }

  /** Removes the worktree at `path`, changes and all. Its branch stays. */
  async removeWorktree(repo: string, path: string): Promise<void> {
    await gitIn(repo, 'worktree', 'remove', '--force', resolve(path));
  }

  /**
   * Commits every change in `folder`, new files included, as the repo's own
   * user. `false` if there was nothing to commit.
   */
  async commitAll(folder: string, message: string): Promise<boolean> {
    await gitIn(folder, 'add', '--all');
    if ((await gitIn(folder, 'status', '--porcelain')).trim() === '') {
      return false;
    }
    await gitIn(folder, 'commit', '--quiet', '--message', message);
    return true;
  }

  /**
   * Merges `branch` into the branch checked out in `folder`, as a merge
   * commit. A conflict aborts the merge and throws MergeConflictError.
   */
  async merge(folder: string, branch: string): Promise<void> {
    try {
      await gitIn(folder, 'merge', '--quiet', '--no-ff', '--no-edit', branch);
    } catch (error) {
      const into = (await gitIn(folder, 'branch', '--show-current')).trim();
      if (await this.merging(folder)) {
        await gitIn(folder, 'merge', '--abort');
        throw new MergeConflictError(branch, into);
      }
      throw error;
    }
  }

  /** Whether a merge is stopped halfway in `folder`. */
  private async merging(folder: string): Promise<boolean> {
    try {
      await gitIn(folder, 'rev-parse', '--quiet', '--verify', 'MERGE_HEAD');
      return true;
    } catch {
      return false;
    }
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
