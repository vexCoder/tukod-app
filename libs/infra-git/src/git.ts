import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {copyFile, mkdir, rm, writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, dirname, join, resolve} from 'node:path';
import {promisify} from 'node:util';

const execFileAsync = promisify(execFile);

/** Git's exit code for a fatal error, like a folder that isn't in a repo. */
const FATAL = 128;

/** Enough for a large diff or file list. */
const MAX_OUTPUT = 256 * 1024 * 1024;

/** Who tukod's own snapshot commits are by. They're never on a branch. */
const SNAPSHOT_AUTHOR = {
  GIT_AUTHOR_NAME: 'tukod',
  GIT_AUTHOR_EMAIL: 'tukod@localhost',
  GIT_COMMITTER_NAME: 'tukod',
  GIT_COMMITTER_EMAIL: 'tukod@localhost',
};

/** A file that differs from HEAD in a working folder, as `git status` says. */
export interface ChangedPath {
  path: string;
  /** Git's two status letters, like ` M`, `??` or `D `. */
  status: string;
}

/** How applying a patch went. */
/** A binary file that changed, with its sizes in bytes before and after. */
export interface BinarySize {
  path: string;
  /** `null` if it was new. */
  before: number | null;
  /** `null` if it was deleted. */
  after: number | null;
}

export interface ApplyResult {
  /** It applied cleanly. */
  ok: boolean;
  /** The files left with conflict markers in them, if it took a 3-way merge. */
  conflicts: string[];
  /** What git said when it couldn't apply it at all. */
  message: string | null;
}

export interface WorktreeOptions {
  /**
   * Files of the repo to leave out of the worktree's folder, by path from its
   * top. They stay in the repo, and in its snapshots, unchanged.
   */
  leaveOut?: string[];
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
    return lines(out);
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
   * repo at `from` (a branch, or any commit), on no branch of its own. Its
   * parent folders are made if they're missing. Files to leave out aren't
   * put in its folder, through a sparse checkout of its own.
   */
  async addWorktree(
    repo: string,
    path: string,
    from: string,
    {leaveOut = []}: WorktreeOptions = {},
  ): Promise<void> {
    const folder = resolve(path);
    await mkdir(dirname(folder), {recursive: true});
    if (leaveOut.length === 0) {
      await gitIn(repo, 'worktree', 'add', '--quiet', '--detach', folder, from);
      return;
    }
    await gitIn(
      repo,
      'worktree',
      'add',
      '--quiet',
      '--detach',
      '--no-checkout',
      folder,
      from,
    );
    // Its own sparse checkout, in its own config, so the repo's other folders
    // keep everything.
    await gitIn(
      folder,
      'sparse-checkout',
      'set',
      '--no-cone',
      '/*',
      ...leaveOut.map(file => `!/${escapePattern(file)}`),
    );
    await gitIn(folder, 'read-tree', '-mu', 'HEAD');
  }

  /**
   * Removes the worktree at `path`, changes and all. Branches made in it
   * stay, with their commits: they are the repo's.
   */
  async removeWorktree(repo: string, path: string): Promise<void> {
    await gitIn(repo, 'worktree', 'remove', '--force', resolve(path));
  }

  /**
   * The repo's files at `commit` bigger than `bytes`, by path from its top,
   * like media to leave out of a folder that only holds code.
   */
  async filesOver(
    repo: string,
    commit: string,
    bytes: number,
  ): Promise<string[]> {
    const out = await gitIn(repo, 'ls-tree', '-r', '-l', '-z', commit);
    return out
      .split('\0')
      .filter(entry => entry !== '')
      .flatMap(entry => {
        const tab = entry.indexOf('\t');
        const [, type, , size] = entry.slice(0, tab).split(/\s+/);
        const big = type === 'blob' && Number(size) > bytes;
        return big ? [entry.slice(tab + 1)] : [];
      });
  }

  /**
   * The git-ignored `.env` and `.env.*` files in the repo's folder, by path
   * from its top. Ones inside ignored folders, like `node_modules`, aren't
   * among them.
   */
  async ignoredEnvFiles(repo: string): Promise<string[]> {
    const out = await gitIn(
      repo,
      'ls-files',
      '--others',
      '--ignored',
      '--exclude-standard',
      '--directory',
      '-z',
    );
    return out
      .split('\0')
      .filter(path => path !== '' && !path.endsWith('/'))
      .filter(path => /^\.env(\..+)?$/.test(basename(path)));
  }

  /**
   * Saves everything in the folder now, changed, new and deleted files too
   * (ignored ones aren't), as a commit on top of its HEAD, kept under `ref`.
   * Nothing in the folder or its index changes, and the commit is on no
   * branch. Files a sparse checkout leaves out are kept as they are. Returns
   * the commit.
   */
  async snapshot(folder: string, ref: string): Promise<string> {
    const index = resolve(
      folder,
      (await gitIn(folder, 'rev-parse', '--git-path', 'index')).trim(),
    );
    const temp = join(tmpdir(), `tukod-index-${randomUUID()}`);
    try {
      if (existsSync(index)) await copyFile(index, temp);
      const env = {GIT_INDEX_FILE: temp};
      await gitWith(folder, env, 'add', '--all');
      const tree = (await gitWith(folder, env, 'write-tree')).trim();
      const head = (await gitIn(folder, 'rev-parse', 'HEAD')).trim();
      const commit = (
        await gitWith(
          folder,
          SNAPSHOT_AUTHOR,
          'commit-tree',
          tree,
          '-p',
          head,
          '-m',
          'tukod snapshot',
        )
      ).trim();
      await gitIn(folder, 'update-ref', ref, commit);
      return commit;
    } finally {
      await rm(temp, {force: true});
    }
  }

  /** The commit `ref` names, or `null` if it names none. */
  async resolveRef(repo: string, ref: string): Promise<string | null> {
    try {
      const out = await gitIn(
        repo,
        'rev-parse',
        '--verify',
        '--quiet',
        `${ref}^{commit}`,
      );
      return out.trim() || null;
    } catch {
      return null;
    }
  }

  /** Points `ref` at `commit`. */
  async setRef(repo: string, ref: string, commit: string): Promise<void> {
    await gitIn(repo, 'update-ref', ref, commit);
  }

  /** The refs under `prefix`, like `refs/tukod/APP-3/W1/`, in name order. */
  async listRefs(repo: string, prefix: string): Promise<string[]> {
    const out = await gitIn(
      repo,
      'for-each-ref',
      '--format=%(refname)',
      prefix,
    );
    return lines(out);
  }

  /** Deletes every ref under `prefix`. */
  async deleteRefs(repo: string, prefix: string): Promise<void> {
    const refs = await this.listRefs(repo, prefix);
    if (refs.length === 0) return;
    await gitWith(repo, {}, 'update-ref', '--stdin', {
      input: refs.map(ref => `delete ${ref}\n`).join(''),
    });
  }

  /** The commit the folder is on. */
  async head(folder: string): Promise<string> {
    return (await gitIn(folder, 'rev-parse', 'HEAD')).trim();
  }

  /** How many commits in `commit`'s history no local branch has. */
  async commitsOnNoBranch(repo: string, commit: string): Promise<number> {
    const out = await gitIn(
      repo,
      'rev-list',
      '--count',
      commit,
      '--not',
      '--branches',
    );
    return Number(out.trim()) || 0;
  }

  /** The local branches that have `commit` in their history. */
  async branchesContaining(repo: string, commit: string): Promise<string[]> {
    const out = await gitIn(
      repo,
      'branch',
      '--format=%(refname:short)',
      '--contains',
      commit,
    );
    return lines(out);
  }

  /**
   * What changed from `from` to `to`, as a unified diff: commits, or the
   * folder as it is now when `to` is left out. Renames are found.
   */
  async diff(folder: string, from: string, to?: string): Promise<string> {
    return gitIn(
      folder,
      '-c',
      'core.quotePath=false',
      'diff',
      '--no-color',
      '--no-ext-diff',
      '--find-renames',
      from,
      ...(to === undefined ? [] : [to]),
    );
  }

  /** The binary files that changed from `from` to `to`, with their sizes in bytes: `null` where one isn't there. */
  async binarySizes(
    repo: string,
    from: string,
    to: string,
  ): Promise<BinarySize[]> {
    // Git counts no lines in a binary file: its line counts are dashes.
    const out = await gitIn(
      repo,
      '-c',
      'core.quotePath=false',
      'diff',
      '--numstat',
      '-z',
      '--no-renames',
      from,
      to,
    );
    const paths = out
      .split('\0')
      .filter(entry => entry.startsWith('-\t-\t'))
      .map(entry => entry.slice(4));
    const sizeAt = async (rev: string, path: string) => {
      try {
        return Number(
          (await gitIn(repo, 'cat-file', '-s', `${rev}:${path}`)).trim(),
        );
      } catch {
        return null;
      }
    };
    return Promise.all(
      paths.map(async path => ({
        path,
        before: await sizeAt(from, path),
        after: await sizeAt(to, path),
      })),
    );
  }

  /** What changed from `from` to `to`, as a patch git can apply, binary files too. */
  async patch(folder: string, from: string, to: string): Promise<string> {
    return gitIn(
      folder,
      'diff',
      '--no-color',
      '--no-ext-diff',
      '--binary',
      '--full-index',
      from,
      to,
    );
  }

  /**
   * Applies the patch to the folder's files, or takes it back out with
   * `reverse`. It tries a clean apply first, then a 3-way merge, which may
   * leave conflict markers in some files. The folder's index is left as it
   * was.
   */
  async apply(
    folder: string,
    patch: string,
    {reverse = false}: {reverse?: boolean} = {},
  ): Promise<ApplyResult> {
    if (patch.trim() === '') return {ok: true, conflicts: [], message: null};
    const file = join(tmpdir(), `tukod-patch-${randomUUID()}.patch`);
    const temp = join(tmpdir(), `tukod-index-${randomUUID()}`);
    await writeFile(file, patch);
    const flags = reverse ? ['--reverse'] : [];
    try {
      try {
        await gitIn(folder, 'apply', '--whitespace=nowarn', ...flags, file);
        return {ok: true, conflicts: [], message: null};
      } catch {
        // It didn't apply as it is: a 3-way merge next.
      }
      // A 3-way merge works through an index, which must match the folder's
      // files. The folder's own doesn't when it holds uncommitted work, so
      // the merge gets one of its own that does, thrown away after.
      const index = resolve(
        folder,
        (await gitIn(folder, 'rev-parse', '--git-path', 'index')).trim(),
      );
      if (existsSync(index)) await copyFile(index, temp);
      const env = {GIT_INDEX_FILE: temp};
      await gitWith(folder, env, 'add', '--all');
      let message: string | null = null;
      try {
        await gitWith(
          folder,
          env,
          'apply',
          '--3way',
          '--whitespace=nowarn',
          ...flags,
          file,
        );
      } catch (error) {
        message = errorText(error);
      }
      const conflicts = lines(
        await gitWith(folder, env, 'diff', '--name-only', '--diff-filter=U'),
      );
      if (conflicts.length > 0) return {ok: false, conflicts, message};
      if (message !== null) return {ok: false, conflicts: [], message};
      return {ok: true, conflicts: [], message: null};
    } finally {
      await rm(file, {force: true});
      await rm(temp, {force: true});
    }
  }

  /**
   * Makes the folder exactly `commit`: its HEAD moves there (on no branch,
   * if it was on none), and changed and new files that aren't ignored go.
   * Files a sparse checkout leaves out stay out.
   */
  async resetHard(folder: string, commit: string): Promise<void> {
    await gitIn(folder, 'reset', '--quiet', '--hard', commit);
    await gitIn(folder, 'clean', '--quiet', '--force', '-d');
  }

  /**
   * Puts these files of the folder back as they are in `commit`, leaving its
   * index alone. A file `commit` doesn't have is deleted.
   */
  async restoreFiles(
    folder: string,
    commit: string,
    paths: string[],
  ): Promise<void> {
    for (const path of paths) {
      const inCommit = await gitIn(
        folder,
        'cat-file',
        '-e',
        `${commit}:${path}`,
      )
        .then(() => true)
        .catch(() => false);
      if (inCommit) {
        await gitIn(
          folder,
          'restore',
          `--source=${commit}`,
          '--worktree',
          '--',
          path,
        );
      } else {
        await rm(join(folder, path), {force: true});
      }
    }
  }

  /**
   * A new commit: `commit` with the patch applied, or taken back out with
   * `reverse`, without touching any folder. `null` when it doesn't apply
   * cleanly.
   */
  async applyToCommit(
    repo: string,
    commit: string,
    patch: string,
    {reverse = false}: {reverse?: boolean} = {},
  ): Promise<string | null> {
    if (patch.trim() === '') return commit;
    const temp = join(tmpdir(), `tukod-index-${randomUUID()}`);
    const file = join(tmpdir(), `tukod-patch-${randomUUID()}.patch`);
    await writeFile(file, patch);
    try {
      const env = {GIT_INDEX_FILE: temp};
      await gitWith(repo, env, 'read-tree', commit);
      await gitWith(
        repo,
        env,
        'apply',
        '--cached',
        '--whitespace=nowarn',
        ...(reverse ? ['--reverse'] : []),
        file,
      );
      const tree = (await gitWith(repo, env, 'write-tree')).trim();
      return (
        await gitWith(
          repo,
          SNAPSHOT_AUTHOR,
          'commit-tree',
          tree,
          '-p',
          commit,
          '-m',
          'tukod snapshot',
        )
      ).trim();
    } catch {
      return null;
    } finally {
      await rm(temp, {force: true});
      await rm(file, {force: true});
    }
  }

  /**
   * The files in the folder that differ from its HEAD: changed, new (not
   * ignored) and deleted ones.
   */
  async changedPaths(folder: string): Promise<ChangedPath[]> {
    const out = await gitIn(
      folder,
      '-c',
      'core.quotePath=false',
      'status',
      '--porcelain=v1',
      '-z',
      '--untracked-files=all',
    );
    const entries = out.split('\0');
    const changed: ChangedPath[] = [];
    for (let at = 0; at < entries.length; at += 1) {
      const entry = entries[at] ?? '';
      if (entry.length < 4) continue;
      const status = entry.slice(0, 2);
      changed.push({status, path: entry.slice(3)});
      // A rename names where it came from next.
      if (status.startsWith('R') || status.startsWith('C')) at += 1;
    }
    return changed;
  }

  /** The files that differ between two commits, by path. */
  async changedBetween(
    repo: string,
    from: string,
    to: string,
  ): Promise<string[]> {
    const out = await gitIn(
      repo,
      '-c',
      'core.quotePath=false',
      'diff',
      '--name-only',
      '-z',
      '--no-renames',
      from,
      to,
    );
    return out.split('\0').filter(path => path !== '');
  }
}

/** A path as a sparse-checkout pattern matches it, and nothing else. */
function escapePattern(path: string): string {
  return path.replace(/\\/g, '/').replace(/([*?[\]!#\\])/g, '\\$1');
}

function lines(out: string): string[] {
  return out
    .split('\n')
    .map(line => line.trim())
    .filter(line => line !== '');
}

/** Runs git in `folder` and gives back what it printed. */
async function gitIn(folder: string, ...args: string[]): Promise<string> {
  const {stdout} = await execFileAsync(
    'git',
    ['-C', resolve(folder), ...args],
    {maxBuffer: MAX_OUTPUT},
  );
  return stdout;
}

/**
 * Runs git in `folder` with more environment, maybe feeding it `input`, and
 * gives back what it printed.
 */
function gitWith(
  folder: string,
  env: Record<string, string>,
  ...args: Array<string | {input: string}>
): Promise<string> {
  const input = args.find(
    (arg): arg is {input: string} => typeof arg !== 'string',
  );
  const words = args.filter((arg): arg is string => typeof arg === 'string');
  return new Promise((done, fail) => {
    const child = execFile(
      'git',
      ['-C', resolve(folder), ...words],
      {env: {...process.env, ...env}, maxBuffer: MAX_OUTPUT},
      (error, stdout) => (error ? fail(error) : done(stdout)),
    );
    if (input) child.stdin?.end(input.input);
  });
}

function exitCode(error: unknown): number | null {
  return error instanceof Error &&
    'code' in error &&
    typeof error.code === 'number'
    ? error.code
    : null;
}

function errorText(error: unknown): string {
  if (error && typeof error === 'object' && 'stderr' in error) {
    const stderr = String((error as {stderr: unknown}).stderr).trim();
    if (stderr !== '') return stderr;
  }
  return error instanceof Error ? error.message : String(error);
}
