import type {FileChange, Git, HistoryCommit} from '@tukod/infra-git';
import {describe, expect, it, vi} from 'vite-plus/test';
import {lineOwners} from './line-owners';

/** Where every diff here starts. */
const START = 'start';

/** A commit of the history, saying whose it is, and the files it changed. */
const commit = (
  name: string,
  message: string,
  ...files: Array<string | {path: string; previousPath: string}>
): HistoryCommit => ({
  commit: name,
  message,
  files: files.map(file =>
    typeof file === 'string' ? {path: file, previousPath: null} : file,
  ),
});

/** A changed file: lines given as `[from, to]`. */
const changed = (
  path: string,
  {
    previousPath = null,
    added = [],
    deleted = [],
  }: {
    previousPath?: string | null;
    added?: Array<[from: number, to: number]>;
    deleted?: Array<[from: number, to: number]>;
  } = {},
): FileChange => ({
  path,
  previousPath,
  added: added.map(([from, to]) => ({from, to})),
  deleted: deleted.map(([from, to]) => ({from, to})),
});

/** What git knows of one line. */
interface Line {
  /**
   * The commits that changed it, the last one first, down to `START` for a
   * line that was there before. Spacing and moves don't count.
   */
  by: string[];
  /** The last commit that changed it when they do count. `by`'s, if left out. */
  exactly?: string;
}

/**
 * A git that answers as its contract says, from the files that differ, the
 * history, and what is known of each file's lines: who changed each line it
 * has now (`lines`), and which commit had each line it had at the start last
 * (`seen`, and `seenExactly` when spacing counts). An ignored commit is looked
 * through to who changed the line before it; one no one else changed stays
 * its own.
 */
function gitWith({
  files,
  history,
  lines = {},
  seen = {},
  seenExactly = {},
}: {
  files: FileChange[];
  history: HistoryCommit[];
  lines?: Record<string, Line[]>;
  seen?: Record<string, string[]>;
  seenExactly?: Record<string, string[]>;
}) {
  const known = <T>(all: Record<string, T[]>, path: string) =>
    path in all
      ? Promise.resolve(all[path] ?? [])
      : Promise.reject(new Error(`fatal: no such path ${path}`));
  return {
    fileChanges: vi.fn<Git['fileChanges']>().mockResolvedValue(files),
    history: vi.fn<Git['history']>().mockResolvedValue(history),
    blame: vi
      .fn<Git['blame']>()
      .mockImplementation(async (_, {path, exact}, ignore = []) =>
        (await known(lines, path)).map(({by, exactly}) =>
          exact && exactly !== undefined
            ? exactly
            : (by.find(c => !ignore.includes(c)) ?? by[0] ?? ''),
        ),
      ),
    lastSeen: vi
      .fn<Git['lastSeen']>()
      .mockImplementation((_, {path, exact}) =>
        known(exact && path in seenExactly ? seenExactly : seen, path),
      ),
  };
}

/**
 * Whose each part is, from the start to the last commit. A commit saying `W1`
 * is W1's, and one saying nothing is nobody's.
 */
const ownersWith = (
  git: ReturnType<typeof gitWith>,
  order: string[] = ['W1', 'W2', 'W3'],
) =>
  lineOwners(git, '/repo', {
    from: START,
    to: 'end',
    ownerOf: ({message}) => message || null,
    order,
  });

describe('added lines', () => {
  it('are of whoever changed them, in runs of the same owners', async () => {
    const git = gitWith({
      files: [
        changed('a.ts', {
          added: [
            [1, 3],
            [5, 5],
          ],
        }),
      ],
      history: [commit('c1', 'W1', 'a.ts'), commit('c2', 'W2', 'a.ts')],
      lines: {
        'a.ts': [
          {by: ['c1']},
          {by: ['c1']},
          {by: ['c2']},
          {by: [START]},
          {by: ['c2']},
        ],
      },
    });

    expect(await ownersWith(git)).toEqual([
      {
        path: 'a.ts',
        owners: ['W1', 'W2'],
        added: [
          {from: 1, to: 2, owners: ['W1']},
          {from: 3, to: 3, owners: ['W2']},
          {from: 5, to: 5, owners: ['W2']},
        ],
        deleted: [],
      },
    ]);
    expect(git.fileChanges).toHaveBeenCalledWith('/repo', START, 'end');
    expect(git.history).toHaveBeenCalledWith('/repo', START, 'end');
    expect(git.blame.mock.calls[0]).toEqual([
      '/repo',
      {from: START, to: 'end', path: 'a.ts'},
    ]);
  });

  it('are of everyone who changed them, listed in the order given', async () => {
    const git = gitWith({
      files: [changed('a.ts', {added: [[1, 2]]})],
      history: [
        commit('c1', 'W1', 'a.ts'),
        commit('c2', 'W2', 'a.ts'),
        commit('c3', 'W3', 'a.ts'),
      ],
      lines: {'a.ts': [{by: ['c3', 'c2', 'c1', START]}, {by: ['c2', START]}]},
    });

    expect(await ownersWith(git, ['W3', 'W1', 'W2'])).toEqual([
      {
        path: 'a.ts',
        owners: ['W3', 'W1', 'W2'],
        added: [
          {from: 1, to: 1, owners: ['W3', 'W1', 'W2']},
          {from: 2, to: 2, owners: ['W2']},
        ],
        deleted: [],
      },
    ]);
    // Each is asked about without the others' commits.
    expect(git.blame.mock.calls.slice(1).map(([, , ignore]) => ignore)).toEqual(
      expect.arrayContaining([
        ['c2', 'c3'],
        ['c1', 'c3'],
        ['c1', 'c2'],
      ]),
    );
  });

  it('are of one owner once, however many of its commits changed them', async () => {
    const git = gitWith({
      files: [changed('a.ts', {added: [[1, 1]]})],
      history: [
        commit('c1', 'W1', 'a.ts'),
        commit('c2', 'W2', 'a.ts'),
        commit('c3', 'W1', 'a.ts'),
      ],
      lines: {'a.ts': [{by: ['c3', 'c2', 'c1', START]}]},
    });

    const [file] = await ownersWith(git);

    expect(file?.added).toEqual([{from: 1, to: 1, owners: ['W1', 'W2']}]);
  });

  it("aren't of whoever changed the file elsewhere", async () => {
    const git = gitWith({
      files: [changed('a.ts', {added: [[1, 1]]})],
      history: [commit('c1', 'W1', 'a.ts'), commit('c2', 'W2', 'a.ts')],
      lines: {'a.ts': [{by: ['c1', START]}]},
    });

    expect(await ownersWith(git)).toEqual([
      {
        path: 'a.ts',
        owners: ['W1'],
        added: [{from: 1, to: 1, owners: ['W1']}],
        deleted: [],
      },
    ]);
  });

  it("are left out when they are nobody's", async () => {
    const git = gitWith({
      files: [changed('a.ts', {added: [[1, 3]]})],
      history: [commit('c0', '', 'a.ts'), commit('c1', 'W1', 'a.ts')],
      lines: {'a.ts': [{by: ['c1']}, {by: ['c0']}, {by: ['c1']}]},
    });

    const [file] = await ownersWith(git);

    expect(file?.added).toEqual([
      {from: 1, to: 1, owners: ['W1']},
      {from: 3, to: 3, owners: ['W1']},
    ]);
  });

  it("stay their author's when someone else only moved or indented them", async () => {
    const git = gitWith({
      files: [changed('a.ts', {added: [[1, 1]]})],
      history: [commit('c1', 'W1', 'a.ts'), commit('c2', 'W2', 'a.ts')],
      lines: {'a.ts': [{by: ['c1'], exactly: 'c2'}]},
    });

    const [file] = await ownersWith(git);

    expect(file?.added).toEqual([{from: 1, to: 1, owners: ['W1']}]);
  });

  it("are of whoever moved or indented them when they're no one's else", async () => {
    const git = gitWith({
      files: [changed('a.ts', {added: [[1, 3]]})],
      history: [
        commit('c0', '', 'a.ts'),
        commit('c1', 'W1', 'a.ts'),
        commit('c2', 'W2', 'a.ts'),
      ],
      lines: {
        'a.ts': [
          {by: [START], exactly: 'c2'},
          {by: ['c1'], exactly: 'c2'},
          {by: [START], exactly: 'c0'},
        ],
      },
    });

    const [file] = await ownersWith(git);

    expect(file?.added).toEqual([
      {from: 1, to: 1, owners: ['W2']},
      {from: 2, to: 2, owners: ['W1']},
    ]);
    expect(git.blame).toHaveBeenLastCalledWith('/repo', {
      from: START,
      to: 'end',
      path: 'a.ts',
      exact: true,
    });
  });

  it('copied in from another file are of whoever wrote them there', async () => {
    const git = gitWith({
      files: [changed('b.ts', {added: [[1, 1]]})],
      history: [commit('c1', 'W1', 'a.ts'), commit('c2', 'W2', 'b.ts')],
      lines: {'b.ts': [{by: ['c1'], exactly: 'c2'}]},
    });

    const [file] = await ownersWith(git);

    expect(file).toMatchObject({
      owners: ['W1'],
      added: [{from: 1, to: 1, owners: ['W1']}],
    });
  });
});

describe('deleted lines', () => {
  it('are of whose commit came after the last one that had them', async () => {
    const git = gitWith({
      files: [
        changed('a.ts', {
          deleted: [
            [1, 3],
            [5, 5],
          ],
        }),
      ],
      history: [
        commit('c1', 'W1', 'a.ts'),
        commit('c2', 'W2', 'a.ts'),
        commit('c3', '', 'a.ts'),
      ],
      seen: {'a.ts': [START, START, 'c1', 'c3', 'c2']},
    });

    expect(await ownersWith(git)).toEqual([
      {
        path: 'a.ts',
        owners: ['W1', 'W2'],
        added: [],
        deleted: [
          {from: 1, to: 2, owners: ['W1']},
          {from: 3, to: 3, owners: ['W2']},
        ],
      },
    ]);
    expect(git.blame).not.toHaveBeenCalled();
  });

  it('are looked up where the file was before it moved', async () => {
    const git = gitWith({
      files: [changed('new.ts', {previousPath: 'old.ts', deleted: [[2, 2]]})],
      history: [
        commit('c1', 'W1', 'old.ts'),
        commit('c2', 'W2', {path: 'new.ts', previousPath: 'old.ts'}),
      ],
      seen: {'old.ts': ['c2', START]},
    });

    expect(await ownersWith(git)).toEqual([
      {
        path: 'new.ts',
        owners: ['W1'],
        added: [],
        deleted: [{from: 2, to: 2, owners: ['W1']}],
      },
    ]);
    expect(git.lastSeen.mock.calls).toEqual([
      ['/repo', {from: START, to: 'end', path: 'old.ts', exact: false}],
    ]);
  });

  it('are of whoever changed their spacing when that is all that happened to them', async () => {
    const git = gitWith({
      files: [changed('a.ts', {deleted: [[1, 2]]})],
      history: [commit('c1', 'W1', 'a.ts'), commit('c2', 'W2', 'a.ts')],
      // The last commit still has line 1, but for its spacing.
      seen: {'a.ts': ['c2', START]},
      seenExactly: {'a.ts': ['c1', 'c1']},
    });

    const [file] = await ownersWith(git);

    expect(file?.deleted).toEqual([
      {from: 1, to: 1, owners: ['W2']},
      {from: 2, to: 2, owners: ['W1']},
    ]);
  });
});

describe('a file', () => {
  it('is of everyone who changed a line of it, added or deleted', async () => {
    const git = gitWith({
      files: [changed('a.ts', {added: [[1, 1]], deleted: [[1, 1]]})],
      history: [
        commit('c1', 'W1', 'a.ts'),
        commit('c2', 'W2', 'a.ts'),
        commit('c3', 'W3', 'a.ts'),
      ],
      lines: {'a.ts': [{by: ['c2', START]}]},
      seen: {'a.ts': [START]},
    });

    const [file] = await ownersWith(git);

    expect(file).toEqual({
      path: 'a.ts',
      owners: ['W1', 'W2'],
      added: [{from: 1, to: 1, owners: ['W2']}],
      deleted: [{from: 1, to: 1, owners: ['W1']}],
    });
  });

  it('with no lines to tell by, like a picture or one only moved, is of everyone who touched it, back through its moves', async () => {
    const git = gitWith({
      files: [changed('new/logo.png', {previousPath: 'logo.png'})],
      history: [
        commit('c1', 'W1', 'logo.png'),
        commit('c2', '', 'logo.png'),
        commit('c3', 'W2', 'other.png'),
        commit('c4', 'W3', {path: 'new/logo.png', previousPath: 'logo.png'}),
        // Another file where it was once isn't it.
        commit('c5', 'W2', 'logo.png'),
      ],
    });

    expect(await ownersWith(git)).toEqual([
      {
        path: 'new/logo.png',
        owners: ['W1', 'W3'],
        added: [],
        deleted: [],
      },
    ]);
    expect(git.blame).not.toHaveBeenCalled();
    expect(git.lastSeen).not.toHaveBeenCalled();
  });

  it("is of no one when only nobody's commits changed it", async () => {
    const git = gitWith({
      files: [changed('a.ts', {added: [[1, 1]]})],
      history: [commit('c1', 'W1', 'b.ts'), commit('c0', '', 'a.ts')],
      lines: {'a.ts': [{by: ['c0']}]},
    });

    expect(await ownersWith(git)).toEqual([
      {path: 'a.ts', owners: [], added: [], deleted: []},
    ]);
  });

  it('comes in the order git lists them, a few looked at at once', async () => {
    const paths = Array.from({length: 14}, (_, at) => `${at}.ts`);
    const git = gitWith({
      files: paths.map(path => changed(path, {added: [[1, 1]]})),
      history: [commit('c1', 'W1', ...paths)],
      lines: Object.fromEntries(paths.map(path => [path, [{by: ['c1']}]])),
    });
    let running = 0;
    let most = 0;
    git.blame.mockImplementation(async () => {
      running += 1;
      most = Math.max(most, running);
      await new Promise(resolve => setTimeout(resolve, 1));
      running -= 1;
      return ['c1'];
    });

    const files = await ownersWith(git);

    expect(files.map(({path, owners}) => [path, owners])).toEqual(
      paths.map(path => [path, ['W1']]),
    );
    expect(most).toBe(6);
  });

  it('is none when nothing changed', async () => {
    const git = gitWith({files: [], history: []});

    expect(await ownersWith(git)).toEqual([]);
  });
});
