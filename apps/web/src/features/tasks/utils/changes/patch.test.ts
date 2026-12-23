import {describe, expect, it} from 'vite-plus/test';
import {parsePatch, totalOf, withSizes} from './patch';

/** What `git diff --find-renames` printed for a repo with one of each kind of change. */
const PATCH = [
  'diff --git a/fresh.ts b/fresh.ts',
  'new file mode 100644',
  'index 0000000..d5a09df',
  '--- /dev/null',
  '+++ b/fresh.ts',
  '@@ -0,0 +1 @@',
  '+brand new',
  'diff --git a/gone.txt b/gone.txt',
  'deleted file mode 100644',
  'index 0d30f1c..0000000',
  '--- a/gone.txt',
  '+++ /dev/null',
  '@@ -1 +0,0 @@',
  '-old file',
  'diff --git a/keep.txt b/keep.txt',
  'index c9e9e05..5d4832f 100644',
  '--- a/keep.txt',
  '+++ b/keep.txt',
  '@@ -1,6 +1,6 @@',
  ' one',
  ' two',
  '-three',
  '+THREE',
  ' four',
  ' five',
  ' six',
  '@@ -8,3 +8,4 @@ seven',
  ' eight',
  ' nine',
  ' ten',
  '+eleven',
  'diff --git a/logo.png b/logo.png',
  'index 0f49c4a..66bf8fd 100644',
  'Binary files a/logo.png and b/logo.png differ',
  'diff --git a/moved.txt b/renamed.txt',
  'similarity index 87%',
  'rename from moved.txt',
  'rename to renamed.txt',
  'index 71ac1b5..b9a82af 100644',
  '--- a/moved.txt',
  '+++ b/renamed.txt',
  '@@ -5,4 +5,4 @@ d',
  ' e',
  ' f',
  ' g',
  '-h',
  '+H',
  'diff --git a/run.sh b/run.sh',
  'old mode 100644',
  'new mode 100755',
  'diff --git a/tail.txt b/tail.txt',
  'index 20cbb4d..c4fd26e 100644',
  '--- a/tail.txt',
  '+++ b/tail.txt',
  '@@ -1 +1 @@',
  '-no newline',
  '\\ No newline at end of file',
  '+no newline still',
  '\\ No newline at end of file',
  'diff --git a/with space.txt b/with space.txt',
  'index 587be6b..b77b4eb 100644',
  '--- a/with space.txt\t',
  '+++ b/with space.txt\t',
  '@@ -1 +1,2 @@',
  ' x',
  '+y',
  '',
].join('\n');

const files = () => parsePatch(PATCH);
const file = (path: string) => files().find(f => f.path === path)!;

describe('parsePatch', () => {
  it('reads nothing from an empty diff', () => {
    expect(parsePatch('')).toEqual([]);
  });

  it('reads each file in the diff’s order, with how it changed from git’s headers', () => {
    expect(
      files().map(f => [f.path, f.oldPath, f.status, f.added, f.removed]),
    ).toEqual([
      ['fresh.ts', null, 'added', 1, 0],
      ['gone.txt', null, 'deleted', 0, 1],
      ['keep.txt', null, 'modified', 2, 1],
      ['logo.png', null, 'modified', 0, 0],
      ['renamed.txt', 'moved.txt', 'renamed', 1, 1],
      ['run.sh', null, 'modified', 0, 0],
      ['tail.txt', null, 'modified', 1, 1],
      ['with space.txt', null, 'modified', 1, 0],
    ]);
  });

  it('names the blobs each file’s text is in, before and after', () => {
    expect(files().map(f => [f.path, f.blobs.before, f.blobs.after])).toEqual([
      ['fresh.ts', null, 'd5a09df'],
      ['gone.txt', '0d30f1c', null],
      ['keep.txt', 'c9e9e05', '5d4832f'],
      ['logo.png', '0f49c4a', '66bf8fd'],
      ['renamed.txt', '71ac1b5', 'b9a82af'],
      // Only its mode changed.
      ['run.sh', null, null],
      ['tail.txt', '20cbb4d', 'c4fd26e'],
      ['with space.txt', '587be6b', 'b77b4eb'],
    ]);
  });

  it('reads each hunk with its @@ line and where it starts in the file before and after', () => {
    expect(
      file('keep.txt').hunks.map(h => [
        h.header,
        h.oldStart,
        h.oldCount,
        h.newStart,
        h.newCount,
      ]),
    ).toEqual([
      ['@@ -1,6 +1,6 @@', 1, 6, 1, 6],
      ['@@ -8,3 +8,4 @@ seven', 8, 3, 8, 4],
    ]);
    // A count left out is one, as git leaves it out for one line.
    expect(file('fresh.ts').hunks[0]).toMatchObject({
      oldStart: 0,
      oldCount: 0,
      newStart: 1,
      newCount: 1,
    });
  });

  it('numbers each line in the file before and after: an added line only after, a removed one only before', () => {
    expect(
      file('keep.txt').hunks.map(h =>
        h.lines.map(l => [l.kind, l.text, l.oldNumber, l.newNumber]),
      ),
    ).toEqual([
      [
        ['context', 'one', 1, 1],
        ['context', 'two', 2, 2],
        ['remove', 'three', 3, null],
        ['add', 'THREE', null, 3],
        ['context', 'four', 4, 4],
        ['context', 'five', 5, 5],
        ['context', 'six', 6, 6],
      ],
      [
        ['context', 'eight', 8, 8],
        ['context', 'nine', 9, 9],
        ['context', 'ten', 10, 10],
        ['add', 'eleven', null, 11],
      ],
    ]);
  });

  it('marks the lines a file ends with when it has no newline after them', () => {
    expect(
      file('tail.txt').hunks[0]!.lines.map(l => [l.kind, l.text, l.noNewline]),
    ).toEqual([
      ['remove', 'no newline', true],
      ['add', 'no newline still', true],
    ]);
    expect(
      file('keep.txt').hunks.flatMap(h => h.lines.map(l => l.noNewline)),
    ).not.toContain(true);
  });

  it('knows a binary file, with no sizes when git only says it differs', () => {
    expect(file('logo.png')).toMatchObject({
      binary: {oldSize: null, newSize: null},
      hunks: [],
    });
    expect(file('keep.txt').binary).toBeNull();
  });

  it('knows a binary file from a GIT binary patch, leaving its sizes to the diff’s binaries', () => {
    const [png] = parsePatch(
      [
        'diff --git a/logo.png b/logo.png',
        'index 0f49c4ae77b43dff338093c78e009676e7e308ba..66bf8fde49b860bdb7c296f4a3ec50b5d5971b6f 100644',
        'GIT binary patch',
        'literal 21700',
        'ZcmZQzWJ=1+ODw8XNX$!7$jvWG1pqDW1+M@A',
        '',
        'literal 18200',
        'QcmZQzWJ=1+ODw7c00^)Gi2wiq',
        '',
      ].join('\n'),
    );

    expect(png).toMatchObject({
      path: 'logo.png',
      status: 'modified',
      binary: {oldSize: null, newSize: null},
      added: 0,
      removed: 0,
      hunks: [],
    });
  });

  it('says when only a file’s mode changed', () => {
    expect(file('run.sh')).toMatchObject({
      mode: {from: '100644', to: '100755'},
      hunks: [],
    });
    expect(file('keep.txt').mode).toBeNull();
  });

  it('takes a name with spaces whole, without the tab git puts after it', () => {
    expect(file('with space.txt').hunks[0]!.lines.map(l => l.text)).toEqual([
      'x',
      'y',
    ]);
  });

  it('names a new empty file from its diff line, as it has no other', () => {
    const [empty] = parsePatch(
      [
        'diff --git a/docs/empty file.md b/docs/empty file.md',
        'new file mode 100644',
        'index 0000000..e69de29',
      ].join('\n'),
    );

    expect(empty).toMatchObject({
      path: 'docs/empty file.md',
      status: 'added',
      hunks: [],
    });
  });

  it('names a deleted binary file by its name before', () => {
    const [gone] = parsePatch(
      [
        'diff --git a/old.png b/old.png',
        'deleted file mode 100644',
        'index 0f49c4a..0000000',
        'Binary files a/old.png and /dev/null differ',
      ].join('\n'),
    );

    expect(gone).toMatchObject({path: 'old.png', status: 'deleted'});
  });

  it('unquotes names git quotes, escapes and UTF-8 bytes too', () => {
    const [quoted] = parsePatch(
      [
        'diff --git "a/say \\"hi\\".txt" "b/say \\"hi\\".txt"',
        'new file mode 100644',
        'index 0000000..bca70f3',
        '--- /dev/null',
        '+++ "b/say \\"hi\\".txt"',
        '@@ -0,0 +1 @@',
        '+q',
      ].join('\n'),
    );
    const [octal] = parsePatch(
      [
        'diff --git "a/na\\303\\257ve.md" "b/na\\303\\257ve.md"',
        'new file mode 100644',
        'index 0000000..e69de29',
      ].join('\n'),
    );

    expect(quoted!.path).toBe('say "hi".txt');
    expect(octal!.path).toBe('naïve.md');
  });

  it('reads a rename with no changes inside from its rename lines', () => {
    const [moved] = parsePatch(
      [
        'diff --git a/src/a.ts b/src/lib/a.ts',
        'similarity index 100%',
        'rename from src/a.ts',
        'rename to src/lib/a.ts',
      ].join('\n'),
    );

    expect(moved).toMatchObject({
      path: 'src/lib/a.ts',
      oldPath: 'src/a.ts',
      status: 'renamed',
      hunks: [],
    });
  });

  it('reads a diff without a/ and b/ before its names', () => {
    const [plain] = parsePatch(
      [
        'diff --git src/a.ts src/a.ts',
        'index 1..2 100644',
        '--- src/a.ts',
        '+++ src/a.ts',
        '@@ -1 +1 @@',
        '-a',
        '+b',
      ].join('\n'),
    );

    expect(plain).toMatchObject({path: 'src/a.ts', added: 1, removed: 1});
  });

  it('drops a carriage return at the end of a line', () => {
    const [crlf] = parsePatch(
      [
        'diff --git a/win.txt b/win.txt',
        '--- a/win.txt',
        '+++ b/win.txt',
        '@@ -1 +1 @@',
        '-old\r',
        '+new\r',
      ].join('\n'),
    );

    expect(crlf!.hunks[0]!.lines.map(l => l.text)).toEqual(['old', 'new']);
  });

  it('keeps a file’s fingerprint while its diff is the same, and changes it when it isn’t', () => {
    const again = parsePatch(PATCH);
    const changed = parsePatch(PATCH.replace('+eleven', '+twelve'));

    expect(again.map(f => f.fingerprint)).toEqual(
      files().map(f => f.fingerprint),
    );
    expect(changed.find(f => f.path === 'keep.txt')!.fingerprint).not.toBe(
      file('keep.txt').fingerprint,
    );
    expect(changed.find(f => f.path === 'fresh.ts')!.fingerprint).toBe(
      file('fresh.ts').fingerprint,
    );
  });
});

describe('totalOf', () => {
  it('counts the files and the lines they add and remove', () => {
    expect(totalOf(files())).toEqual({files: 8, added: 6, removed: 4});
    expect(totalOf([])).toEqual({files: 0, added: 0, removed: 0});
  });
});

describe('withSizes', () => {
  /** A binary file, as the patch gives it: no sizes. */
  const binary = (
    path: string,
    status: 'added' | 'modified' | 'deleted' | 'renamed',
    oldPath: string | null = null,
  ) => ({
    path,
    oldPath,
    status,
    binary: {oldSize: null, newSize: null},
    mode: null,
    added: 0,
    removed: 0,
    hunks: [],
    blobs: {before: null, after: null},
    fingerprint: path,
  });

  it('gives each binary file its sizes before and after, from the binaries by path', () => {
    const files = [
      binary('logo.png', 'modified'),
      binary('icon.png', 'added'),
      binary('old.png', 'deleted'),
    ];

    expect(
      withSizes(files, [
        {path: 'old.png', before: 4096, after: null},
        {path: 'logo.png', before: 18_637, after: 22_221},
        {path: 'icon.png', before: null, after: 812},
      ]).map(f => [f.path, f.binary]),
    ).toEqual([
      ['logo.png', {oldSize: 18_637, newSize: 22_221}],
      ['icon.png', {oldSize: null, newSize: 812}],
      ['old.png', {oldSize: 4096, newSize: null}],
    ]);
  });

  it('gives a renamed binary file its size before from where it was, and after from where it is', () => {
    const [moved] = withSizes(
      [binary('img/new.png', 'renamed', 'img/old.png')],
      [
        {path: 'img/new.png', before: null, after: 2048},
        {path: 'img/old.png', before: 1024, after: null},
      ],
    );

    expect(moved!.binary).toEqual({oldSize: 1024, newSize: 2048});
  });

  it('leaves text files, and binary ones the binaries don’t name, as they are', () => {
    const text = file('keep.txt');
    const unnamed = binary('other.png', 'modified');

    const [a, b] = withSizes(
      [text, unnamed],
      [{path: 'keep.txt', before: 10, after: 20}],
    );

    expect(a).toBe(text);
    expect(b).toBe(unnamed);
  });
});
