import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {copyFile, mkdir, rm, stat} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, dirname, join, resolve} from 'node:path';
import {promisify} from 'node:util';
import {removeFolder} from './remove-folder';

const execFileAsync = promisify(execFile);

/** Git's exit code for a fatal error, like a folder that isn't in a repo. */
const FATAL = 128;

/** What `git check-ignore` exits with for a path that isn't ignored. */
const NOT_IGNORED = 1;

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

/** A binary file that changed, with its sizes in bytes before and after. */
export interface BinarySize {
  path: string;
  /** `null` if it was new. */
  before: number | null;
  /** `null` if it was deleted. */
  after: number | null;
}

/** How a snapshot is kept. */
export interface SnapshotOptions {
  /** The commit it goes on top of. The folder's HEAD, unless given. */
  parent?: string;
  /** What its commit says. */
  message?: string;
}

/** A run of lines in a file, both ends included, counted from 1. */
export interface LineRange {
  from: number;
  to: number;
}

/** A file that differs between two commits, and which of its lines do. */
export interface FileChange {
  /** Where it is now, or was if it's gone. */
  path: string;
  /** Where it was before, if it moved. */
  previousPath: string | null;
  /** Lines of the new file the old one didn't have. */
  added: LineRange[];
  /** Lines of the old file the new one doesn't have. */
  deleted: LineRange[];
}

/** A commit between two others, and the files it changed. */
export interface HistoryCommit {
  commit: string;
  message: string;
  files: Array<{path: string; previousPath: string | null}>;
}

/** Which lines to look up, and how closely. */
export interface BlameOptions {
  from: string;
  to: string;
  path: string;
  /** Count spacing changes, and lines that only moved, as changes too. */
  exact?: boolean;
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
   * parent folders are made if they're missing.
   */
  async addWorktree(repo: string, path: string, from: string): Promise<void> {
    const folder = resolve(path);
    await mkdir(dirname(folder), {recursive: true});
    await gitIn(repo, 'worktree', 'add', '--quiet', '--detach', folder, from);
  }

  /**
   * Removes the worktree at `path`, changes and all. Branches made in it
   * stay, with their commits: they are the repo's. One removed already, or
   * only in part, ends the same.
   *
   * It is through only once the folder is gone. Git alone isn't enough: it
   * leaves a folder with links in it, and one that a program is in, which
   * gets `waitMs` to leave, or ten seconds.
   */
  async removeWorktree(
    repo: string,
    path: string,
    {waitMs}: {waitMs?: number} = {},
  ): Promise<void> {
    const folder = resolve(path);
    // A worktree's `.git` is a file: a folder is a whole repo.
    if (await isFolder(join(folder, '.git'))) {
      throw new Error(`${folder} is a repo of its own, not a worktree.`);
    }
    // Without it, one removed only in part is never taken for a worktree.
    await rm(join(folder, '.git'), {force: true});
    await removeFolder(folder, waitMs);
    // Twice, for one that was locked.
    const args = ['worktree', 'remove', '--force', '--force', folder];
    await gitIn(repo, ...args).catch(async (error: unknown) => {
      // It is only an error if git still knows the worktree.
      const known = await gitIn(repo, 'worktree', 'list', '--porcelain', '-z');
      const paths = known
        .split('\0')
        .filter(line => line.startsWith('worktree '))
        .map(line => resolve(line.slice('worktree '.length)));
      if (paths.includes(folder)) throw error;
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
   * Whether git ignores this path of the repo, whether or not a file is
   * there. One it already keeps isn't ignored.
   */
  async isIgnored(repo: string, path: string): Promise<boolean> {
    try {
      await gitIn(repo, 'check-ignore', '--quiet', '--', path);
      return true;
    } catch (error) {
      if (exitCode(error) === NOT_IGNORED) return false;
      throw error;
    }
  }

  /**
   * Saves everything in the folder now, changed, new and deleted files too
   * (ignored ones aren't), as a commit on top of `parent`, or of its HEAD,
   * kept under `ref`. Nothing in the folder or its index changes, and the
   * commit is on no branch. Returns the commit.
   */
  async snapshot(
    folder: string,
    ref: string,
    {parent, message = 'tukod snapshot'}: SnapshotOptions = {},
  ): Promise<string> {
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
      const on = parent ?? (await gitIn(folder, 'rev-parse', 'HEAD')).trim();
      const commit = (
        await gitWith(
          folder,
          SNAPSHOT_AUTHOR,
          'commit-tree',
          tree,
          '-p',
          on,
          '-m',
          message,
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

  /** The commits in `commit`'s history that no local branch has, newest first. */
  async commitsOnNoBranch(repo: string, commit: string): Promise<string[]> {
    const out = await gitIn(repo, 'rev-list', commit, '--not', '--branches');
    return out.split('\n').filter(id => id !== '');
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
   * folder as it is now when `to` is left out. Renames are found. Each
   * file's `index` line names its blobs in full, for `blobText`.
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
      '--full-index',
      from,
      ...(to === undefined ? [] : [to]),
    );
  }

  /** The text of a file as git keeps it, by its blob. */
  async blobText(repo: string, blob: string): Promise<string> {
    return gitIn(repo, 'cat-file', 'blob', blob);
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

  /**
   * The files that differ from `from` to `to`, with the lines added and
   * deleted in each. A moved file is one file. Binary files have no lines.
   */
  async fileChanges(
    repo: string,
    from: string,
    to: string,
  ): Promise<FileChange[]> {
    const flags = ['diff', '--no-color', '--no-ext-diff', '--find-renames'];
    const files = nameStatus(
      await gitIn(repo, ...flags, '--name-status', '-z', from, to),
    );
    // The same files in the same order, each starting with its own header. A
    // line of a file never starts so: it has a mark before it.
    const parts = (await gitIn(repo, ...flags, '--unified=0', from, to))
      .split(/^(?=diff --git )/m)
      .filter(part => part !== '');
    return files.map((file, at) => {
      const added: LineRange[] = [];
      const deleted: LineRange[] = [];
      const hunks = (parts[at] ?? '').matchAll(
        /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm,
      );
      for (const [, oldAt, oldCount, newAt, newCount] of hunks) {
        addRange(deleted, Number(oldAt), Number(oldCount ?? 1));
        addRange(added, Number(newAt), Number(newCount ?? 1));
      }
      return {...file, added, deleted};
    });
  }

  /** The commits after `from` up to `to`, oldest first, with their files. */
  async history(
    repo: string,
    from: string,
    to: string,
  ): Promise<HistoryCommit[]> {
    const out = await gitIn(
      repo,
      'log',
      '--reverse',
      '--format=%x01%H%x02%B%x02',
      '--name-status',
      '--find-renames',
      '-z',
      `${from}..${to}`,
    );
    return out
      .split('\u0001')
      .slice(1)
      .map(entry => {
        const [commit = '', message = '', files = ''] = entry.split('\u0002');
        return {
          commit,
          message: message.trim(),
          files: nameStatus(files.replace(/^[\0\n]+/, '')),
        };
      });
  }

  /**
   * Who last changed each line the file has at `to`, as the commit after
   * `from` that did, or `from` itself for a line from before. A commit in
   * `ignore` is looked through, to who changed the line apart from it.
   * Spacing changes don't count, nor lines that moved, unless `exact`.
   */
  async blame(
    repo: string,
    {from, to, path, exact = false}: BlameOptions,
    ignore: readonly string[] = [],
  ): Promise<string[]> {
    return blamed(
      await gitIn(
        repo,
        '-c',
        'blame.ignoreRevsFile=',
        'blame',
        '--porcelain',
        ...(exact ? [] : ['-w', '-M', '-C']),
        ...ignore.flatMap(commit => ['--ignore-rev', commit]),
        `${from}..${to}`,
        '--',
        path,
      ),
    );
  }

  /**
   * Where each line the file had at `from` was last seen, as the latest
   * commit up to `to` that still had it. `path` is its place at `from`.
   */
  async lastSeen(
    repo: string,
    {from, to, path, exact = false}: BlameOptions,
  ): Promise<string[]> {
    return blamed(
      await gitIn(
        repo,
        '-c',
        'blame.ignoreRevsFile=',
        'blame',
        '--reverse',
        '--porcelain',
        ...(exact ? [] : ['-w']),
        `${from}..${to}`,
        '--',
        path,
      ),
    );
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

/** The files a `--name-status -z` lists, a moved one with where it was. */
function nameStatus(
  out: string,
): Array<{path: string; previousPath: string | null}> {
  const words = out.split('\0');
  const files = [];
  for (let at = 0; at + 1 < words.length;) {
    const moved = /^[RC]/.test(words[at] ?? '');
    const path = words[at + (moved ? 2 : 1)] ?? '';
    files.push({path, previousPath: moved ? (words[at + 1] ?? '') : null});
    at += moved ? 3 : 2;
  }
  return files;
}

function addRange(ranges: LineRange[], from: number, count: number): void {
  if (count > 0) ranges.push({from, to: from + count - 1});
}

/** The commit each line has in what `git blame --porcelain` prints. */
function blamed(out: string): string[] {
  const commits: string[] = [];
  // The lines of the file start with a tab, so they can't look like this.
  for (const [, commit = '', line] of out.matchAll(
    /^([0-9a-f]{40,64}) \d+ (\d+)/gm,
  )) {
    commits[Number(line) - 1] = commit;
  }
  return commits;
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

async function isFolder(path: string): Promise<boolean> {
  return stat(path).then(
    found => found.isDirectory(),
    () => false,
  );
}
