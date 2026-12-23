import {type ChildProcess, execFileSync, spawn} from 'node:child_process';
import {once} from 'node:events';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vite-plus/test';
import {FolderInUseError, Git} from '../src/index';

let dir: string;
/** What a test started and may have left running. */
const programs: ChildProcess[] = [];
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

afterEach(async () => {
  for (const program of programs.splice(0)) {
    if (program.exitCode !== null || program.signalCode !== null) continue;
    program.kill();
    await once(program, 'exit');
  }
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

  it('lists the commits made in it that are on no branch, newest first', async () => {
    const folder = repoWithUser('app');
    const path = join(dir, 'worktrees', 'APP', 'APP-1');
    await git.addWorktree(folder, path, 'dev');
    expect(await git.commitsOnNoBranch(folder, await git.head(path))).toEqual(
      [],
    );
    writeFileSync(join(path, 'b.txt'), 'two');
    commit(path, 'Add b');
    const first = out(path, 'rev-parse', 'HEAD');
    writeFileSync(join(path, 'b.txt'), 'three');
    commit(path, 'Change b');
    const second = out(path, 'rev-parse', 'HEAD');

    expect(await git.commitsOnNoBranch(folder, second)).toEqual([
      second,
      first,
    ]);
    run(path, 'branch', 'feat/x');
    expect(await git.commitsOnNoBranch(folder, second)).toEqual([]);
  });

  it('takes the links in it out first, leaving what they lead to', async () => {
    const folder = repoWithUser('app');
    mkdirSync(join(folder, 'node_modules', 'x'), {recursive: true});
    writeFileSync(join(folder, 'node_modules', 'x', 'index.js'), 'kept');
    const path = join(dir, 'worktrees', 'APP', 'APP-1');
    await git.addWorktree(folder, path, 'dev');
    mkdirSync(join(path, 'apps', 'web'), {recursive: true});
    for (const at of ['node_modules', 'apps/web/node_modules']) {
      symlinkSync(join(folder, 'node_modules'), join(path, at), 'junction');
    }

    await git.removeWorktree(folder, path);

    expect(existsSync(path)).toBe(false);
    expect(out(folder, 'worktree', 'list')).not.toContain('APP-1');
    expect(
      readFileSync(join(folder, 'node_modules', 'x', 'index.js'), 'utf8'),
    ).toBe('kept');
  });

  it('can be removed again from wherever it was left', async () => {
    const folder = repoWithUser('app');
    const path = join(dir, 'worktrees', 'APP', 'APP-1');

    // Emptied, and git no longer knows it.
    await git.addWorktree(folder, path, 'dev');
    run(folder, 'worktree', 'remove', '--force', path);
    mkdirSync(path);
    await git.removeWorktree(folder, path);
    expect(existsSync(path)).toBe(false);

    // Gone, and git still knows it.
    await git.addWorktree(folder, path, 'dev');
    rmSync(path, {recursive: true});
    await git.removeWorktree(folder, path);
    expect(out(folder, 'worktree', 'list')).not.toContain('APP-1');

    // Gone altogether.
    await git.removeWorktree(folder, path);
    expect(existsSync(path)).toBe(false);
  });

  /** A program running in the folder, once it is up. */
  async function programIn(path: string): Promise<ChildProcess> {
    const program = spawn(
      process.execPath,
      ['-e', "process.stdout.write('in'); setInterval(() => {}, 1000)"],
      {cwd: path, stdio: ['ignore', 'pipe', 'ignore']},
    );
    programs.push(program);
    await once(program.stdout, 'data');
    return program;
  }

  it('waits for a program that is still in it to leave', async () => {
    const folder = repoWithUser('app');
    const path = join(dir, 'worktrees', 'APP', 'APP-1');
    await git.addWorktree(folder, path, 'dev');
    const program = await programIn(path);

    const removing = git.removeWorktree(folder, path);
    setTimeout(() => program.kill(), 500);
    await removing;

    expect(existsSync(path)).toBe(false);
    expect(out(folder, 'worktree', 'list')).not.toContain('APP-1');
  });

  // Only Windows keeps a folder a program is in.
  it.runIf(process.platform === 'win32')(
    "says so when a program in it won't leave, and is removed once it did",
    async () => {
      const folder = repoWithUser('app');
      const path = join(dir, 'worktrees', 'APP', 'APP-1');
      await git.addWorktree(folder, path, 'dev');
      const program = await programIn(path);

      await expect(
        git.removeWorktree(folder, path, {waitMs: 300}),
      ).rejects.toStrictEqual(new FolderInUseError(path));
      expect(existsSync(path)).toBe(true);

      program.kill();
      await once(program, 'exit');
      await git.removeWorktree(folder, path);
      expect(existsSync(path)).toBe(false);
      expect(out(folder, 'worktree', 'list')).not.toContain('APP-1');
    },
  );

  it("never removes a repo's own folder", async () => {
    const folder = repoWithUser('app');
    const other = repoWithUser('other');

    for (const path of [folder, other]) {
      writeFileSync(join(path, 'a.txt'), 'one');
      await expect(git.removeWorktree(folder, path)).rejects.toThrow(
        `${path} is a repo of its own, not a worktree.`,
      );
      expect(readFileSync(join(path, 'a.txt'), 'utf8')).toBe('one');
    }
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

describe('env files', () => {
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

describe('ignored paths', () => {
  it('knows what git ignores, there or not, and not what it keeps', async () => {
    const folder = repoWithUser('app');
    writeFileSync(join(folder, 'kept.key'), 'one');
    commit(folder, 'Keep a key');
    writeFileSync(join(folder, '.gitignore'), '*.key\nsecrets/\n');
    writeFileSync(join(folder, 'mine.key'), 'two');

    expect(await git.isIgnored(folder, 'mine.key')).toBe(true);
    expect(await git.isIgnored(folder, 'later/other.key')).toBe(true);
    expect(await git.isIgnored(folder, 'secrets/a.json')).toBe(true);
    expect(await git.isIgnored(folder, 'kept.key')).toBe(false);
    expect(await git.isIgnored(folder, 'notes.txt')).toBe(false);
  });

  it('fails where there is no repo, rather than say it isn’t ignored', async () => {
    await expect(git.isIgnored(dir, 'a.key')).rejects.toBeInstanceOf(Error);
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

  it('goes on top of the commit it is given, saying what it is told', async () => {
    const folder = repoWithUser('app');
    const first = await git.snapshot(folder, 'refs/tukod/x');
    writeFileSync(join(folder, 'a.txt'), 'one');

    const second = await git.snapshot(folder, 'refs/tukod/x', {
      parent: first,
      message: 'work item W1',
    });

    expect(out(folder, 'rev-parse', `${second}^`)).toBe(first);
    expect(out(folder, 'log', '-1', '--format=%B', second)).toBe(
      'work item W1',
    );
    expect(out(folder, 'rev-parse', 'HEAD')).not.toBe(first);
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

  it('reads a changed file as it was at either side of a diff, even once it has changed since', async () => {
    const folder = repoWithUser('app');
    writeFileSync(join(folder, 'a.txt'), 'one\nñ\n');
    commit(folder, 'Start');
    writeFileSync(join(folder, 'a.txt'), 'two\nñ\n');
    const snap = await git.snapshot(folder, 'refs/tukod/x');
    writeFileSync(join(folder, 'a.txt'), 'three\n');

    const patch = await git.diff(folder, 'HEAD', snap);
    const [, before = '', after = ''] =
      /^index ([0-9a-f]{40})\.\.([0-9a-f]{40})/m.exec(patch) ?? [];

    expect(await git.blobText(folder, before)).toBe('one\nñ\n');
    expect(await git.blobText(folder, after)).toBe('two\nñ\n');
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

describe('who changed what', () => {
  /** A repo whose files change commit by commit, and the commits by name. */
  const story = async (
    steps: Array<[name: string, change: (folder: string) => void]>,
  ) => {
    const folder = repoWithUser('app');
    const at: Record<string, string> = {};
    for (const [name, change] of steps) {
      change(folder);
      run(folder, 'add', '--all');
      run(folder, 'commit', '--quiet', '--allow-empty', '-m', name);
      at[name] = await git.head(folder);
    }
    const nameOf = (id: string) =>
      Object.keys(at).find(name => at[name] === id) ?? id;
    return {folder, at, nameOf};
  };
  const write =
    (file: string, ...text: string[]) =>
    (folder: string) =>
      writeFileSync(join(folder, file), `${text.join('\n')}\n`);

  it('says which lines of each file were added and deleted, a moved file as one', async () => {
    const body = Array.from({length: 10}, (_, n) => `line number ${n + 1}`);
    const {folder, at} = await story([
      [
        'start',
        folder => {
          write('old name.ts', ...body)(folder);
          write('b.ts', 'one', 'two', 'three')(folder);
          write('gone.ts', 'x', 'y')(folder);
        },
      ],
      [
        'end',
        folder => {
          rmSync(join(folder, 'old name.ts'));
          write('new name.ts', ...body.slice(0, 9), 'changed')(folder);
          write('b.ts', 'zero', 'one', 'three', '@@ -1 +1 @@')(folder);
          rmSync(join(folder, 'gone.ts'));
          writeFileSync(join(folder, 'empty.ts'), '');
          writeFileSync(join(folder, 'logo.bin'), Buffer.alloc(9, 0));
        },
      ],
    ]);

    const changes = await git.fileChanges(
      folder,
      at.start as string,
      at.end as string,
    );

    expect(changes).toEqual([
      {
        path: 'b.ts',
        previousPath: null,
        added: [
          {from: 1, to: 1},
          {from: 4, to: 4},
        ],
        deleted: [{from: 2, to: 2}],
      },
      {path: 'empty.ts', previousPath: null, added: [], deleted: []},
      {
        path: 'gone.ts',
        previousPath: null,
        added: [],
        deleted: [{from: 1, to: 2}],
      },
      {path: 'logo.bin', previousPath: null, added: [], deleted: []},
      {
        path: 'new name.ts',
        previousPath: 'old name.ts',
        added: [{from: 10, to: 10}],
        deleted: [{from: 10, to: 10}],
      },
    ]);
  });

  it('lists the commits between two, oldest first, with the files each changed', async () => {
    const {folder, at} = await story([
      ['start', write('a.ts', 'one', 'two', 'three')],
      ['first', write('b.ts', 'x')],
      [
        'second',
        folder => {
          rmSync(join(folder, 'a.ts'));
          write('moved.ts', 'one', 'two', 'three')(folder);
        },
      ],
      ['nothing', () => {}],
    ]);

    expect(
      await git.history(folder, at.start as string, at.nothing as string),
    ).toEqual([
      {
        commit: at.first,
        message: 'first',
        files: [{path: 'b.ts', previousPath: null}],
      },
      {
        commit: at.second,
        message: 'second',
        files: [{path: 'moved.ts', previousPath: 'a.ts'}],
      },
      {commit: at.nothing, message: 'nothing', files: []},
    ]);
  });

  it('says who last changed each line, not counting spacing and moves unless asked', async () => {
    const {folder, at, nameOf} = await story([
      ['start', write('a.ts', 'const first = 1;', 'const second = 2;')],
      [
        'first',
        write(
          'a.ts',
          'const first = 1;',
          'const second = 2;',
          'const third = 3;',
        ),
      ],
      [
        'second',
        write(
          'a.ts',
          'wrap(() => {',
          '  const first = 1;',
          '  const second = 2;',
          '  const third = 3;',
          '});',
        ),
      ],
    ]);
    const lines = {
      from: at.start as string,
      to: at.second as string,
      path: 'a.ts',
    };

    expect((await git.blame(folder, lines)).map(nameOf)).toEqual([
      'second',
      'start',
      'start',
      'first',
      'second',
    ]);
    expect(
      (await git.blame(folder, {...lines, exact: true})).map(nameOf),
    ).toEqual(['second', 'second', 'second', 'second', 'second']);
  });

  it('looks through commits to ignore, to who else changed the line', async () => {
    const {folder, at, nameOf} = await story([
      ['start', write('a.ts', 'name', 'timeout: 5,', 'end')],
      ['first', write('a.ts', 'name', 'timeout: 10,', 'end')],
      ['second', write('a.ts', 'name', 'timeout: 20,', 'end', 'more')],
    ]);
    const lines = {
      from: at.start as string,
      to: at.second as string,
      path: 'a.ts',
    };

    expect((await git.blame(folder, lines)).map(nameOf)).toEqual([
      'start',
      'second',
      'start',
      'second',
    ]);
    expect(
      (await git.blame(folder, lines, [at.second as string])).map(nameOf),
    ).toEqual(['start', 'first', 'start', 'second']);
  });

  it('says which commit last had each line, through a moved file and to a deleted one', async () => {
    const {folder, at, nameOf} = await story([
      [
        'start',
        folder => {
          write('a.ts', 'keep me', 'drop me', 'change me', 'stay')(folder);
          write('gone.ts', 'all of it')(folder);
        },
      ],
      [
        'first',
        folder => {
          rmSync(join(folder, 'a.ts'));
          write('b.ts', 'keep me', 'drop me', 'changed', 'stay')(folder);
        },
      ],
      [
        'second',
        folder => {
          write('b.ts', '  keep me', 'changed', 'stay')(folder);
          rmSync(join(folder, 'gone.ts'));
        },
      ],
    ]);
    const range = {from: at.start as string, to: at.second as string};
    const seen = async (path: string, exact = false) =>
      (await git.lastSeen(folder, {...range, path, exact})).map(nameOf);

    expect(await seen('a.ts')).toEqual(['second', 'first', 'start', 'second']);
    expect(await seen('a.ts', true)).toEqual([
      'first',
      'first',
      'start',
      'second',
    ]);
    expect(await seen('gone.ts')).toEqual(['first']);
  });
});
