import {describe, expect, it} from 'vite-plus/test';
import {
  type ExpandedFile,
  expanded,
  type LineSpan,
  spansToShow,
} from './expand';
import {parsePatch} from './patch';
import type {OwnedFile} from './views';

const numbered = (count: number, name: string) =>
  Array.from({length: count}, (_, i) => `${name} ${i + 1}`);

/** 100 lines: `one` put in after line 29, and line 80 changed. */
const PATCH = [
  'diff --git a/a.ts b/a.ts',
  'index aa..bb 100644',
  '--- a/a.ts',
  '+++ b/a.ts',
  '@@ -28,4 +28,5 @@ class A {',
  ' line 28',
  ' line 29',
  '+one',
  ' line 30',
  ' line 31',
  '@@ -79,3 +80,3 @@',
  ' line 79',
  '-line 80',
  '+LINE 80',
  ' line 81',
  '',
].join('\n');
const AFTER = numbered(100, 'line')
  .map(line => (line === 'line 80' ? 'LINE 80' : line))
  .toSpliced(29, 0, 'one')
  .join('\n');

const file = (patch = PATCH): OwnedFile => ({
  ...parsePatch(patch)[0]!,
  owners: [],
});

/** Each hunk: how many lines are hidden before it, its @@ line, and its first and last lines. */
const read = (f: ExpandedFile | null) =>
  f && [
    ...f.hunks.map(h => [
      h.hidden,
      h.header,
      h.lines[0]!.text,
      h.lines.at(-1)!.text,
    ]),
    f.hiddenBelow,
  ];
/** The file after presses on the buttons at these places, one after another. */
function pressed(...places: number[]) {
  let shown: LineSpan[] = [];
  for (const at of places) {
    shown = [...shown, ...spansToShow(expanded(file(), AFTER, shown)!, at)];
  }
  return expanded(file(), AFTER, shown);
}

describe('expanded', () => {
  it('counts what is hidden before each hunk and after the last', () => {
    expect(read(expanded(file(), AFTER, []))).toEqual([
      [27, '@@ -28,4 +28,5 @@ class A {', 'line 28', 'line 31'],
      [47, '@@ -79,3 +80,3 @@', 'line 79', 'line 81'],
      19,
    ]);
  });

  it('hides nothing around changes at the file’s start and end', () => {
    const patch = [
      'diff --git a/a.ts b/a.ts',
      'index aa..bb 100644',
      '--- a/a.ts',
      '+++ b/a.ts',
      '@@ -1,2 +1,3 @@',
      '+zero',
      ' line 1',
      ' line 2',
      '',
    ].join('\n');

    expect(read(expanded(file(patch), 'zero\nline 1\nline 2\n', []))).toEqual([
      [0, '@@ -1,2 +1,3 @@', 'zero', 'line 2'],
      0,
    ]);
  });

  it('puts lines back as unchanged ones, numbered on both sides', () => {
    const {hunks} = expanded(file(), AFTER, [{from: 32, to: 33}])!;

    expect(hunks[0]!.lines.slice(-2)).toEqual([
      {
        kind: 'context',
        text: 'line 32',
        oldNumber: 32,
        newNumber: 33,
        noNewline: false,
      },
      {
        kind: 'context',
        text: 'line 33',
        oldNumber: 33,
        newNumber: 34,
        noNewline: false,
      },
    ]);
  });

  it('says so where the last line has no newline after it', () => {
    const last = (text: string) =>
      expanded(file(), text, [{from: 82, to: 100}])!
        .hunks.at(-1)!
        .lines.at(-1);

    expect(last(AFTER)).toMatchObject({text: 'line 100', noNewline: true});
    expect(last(`${AFTER}\n`)).toMatchObject({
      text: 'line 100',
      noNewline: false,
    });
  });

  it('keeps lines shown wherever the changes around them go', () => {
    const shown = [{from: 50, to: 55}];

    expect(read(expanded(file(), AFTER, shown))).toEqual([
      [27, '@@ -28,4 +28,5 @@ class A {', 'line 28', 'line 31'],
      [18, '@@ -50,6 +51,6 @@', 'line 50', 'line 55'],
      [23, '@@ -79,3 +80,3 @@', 'line 79', 'line 81'],
      19,
    ]);
  });

  it('shows the lines a note is under, by their numbers after', () => {
    expect(
      read(
        expanded(
          file(),
          AFTER,
          [],
          [
            {from: 51, to: 52},
            {from: 30, to: 30},
          ],
        ),
      ),
    ).toEqual([
      [27, '@@ -28,4 +28,5 @@ class A {', 'line 28', 'line 31'],
      [18, '@@ -50,2 +51,2 @@', 'line 50', 'line 51'],
      [27, '@@ -79,3 +80,3 @@', 'line 79', 'line 81'],
      19,
    ]);
  });

  it('has nothing to add to a new or deleted file, or one whose text isn’t known', () => {
    const fresh = {...file(), status: 'added' as const};
    const gone = {...file(), status: 'deleted' as const};

    expect(expanded(fresh, AFTER, [])).toBeNull();
    expect(expanded(gone, AFTER, [])).toBeNull();
    expect(expanded(file(), null, [])).toBeNull();
  });
});

describe('spansToShow', () => {
  it('goes 20 lines up from the first hunk, then to the file’s start', () => {
    expect(read(pressed(0))![0]).toEqual([
      7,
      '@@ -8,24 +8,25 @@',
      'line 8',
      'line 31',
    ]);
    expect(read(pressed(0, 0))![0]).toEqual([
      0,
      '@@ -1,31 +1,32 @@',
      'line 1',
      'line 31',
    ]);
  });

  it('goes both ways between two hunks, then makes them one', () => {
    expect(read(pressed(1))).toEqual([
      [27, '@@ -28,24 +28,25 @@', 'line 28', 'line 51'],
      [7, '@@ -59,23 +60,23 @@', 'line 59', 'line 81'],
      19,
    ]);
    expect(read(pressed(1, 1))).toEqual([
      [27, '@@ -28,54 +28,55 @@', 'line 28', 'line 81'],
      19,
    ]);
  });

  it('goes down from the last hunk, no further than the file’s end', () => {
    expect(read(pressed(2))).toEqual([
      [27, '@@ -28,4 +28,5 @@ class A {', 'line 28', 'line 31'],
      [47, '@@ -79,22 +80,22 @@', 'line 79', 'line 100'],
      0,
    ]);
  });
});
