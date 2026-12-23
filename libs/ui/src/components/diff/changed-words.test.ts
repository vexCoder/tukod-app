import {describe, expect, it} from 'vite-plus/test';
import {changedWords, wordsChanged} from './changed-words';
import type {DiffLineData} from './types';

/** What each side changed, as its words. */
function words(before: string, after: string) {
  const spans = wordsChanged(before, after);
  return (
    spans && [
      before.slice(spans.before.from, spans.before.to),
      after.slice(spans.after.from, spans.after.to),
    ]
  );
}

const line = (sign: string, text: string): DiffLineData => ({
  kind: sign === '+' ? 'add' : sign === '-' ? 'remove' : 'context',
  text,
  oldNumber: 1,
  newNumber: 1,
});

describe('wordsChanged', () => {
  it('is only what was put in or taken out', () => {
    expect(
      words("  grant_type: 'refresh',", "  grant_type: 'refresh_token',"),
    ).toEqual(['', '_token']);
    expect(words('run(one, two);', 'run(one);')).toEqual([', two', '']);
  });

  it('is whole words, not the letters in them that differ', () => {
    expect(words('const timeout = 10;', 'const timeout = 100;')).toEqual([
      '10',
      '100',
    ]);
    expect(words('return loadUser(id);', 'return loadUsers(id);')).toEqual([
      'loadUser',
      'loadUsers',
    ]);
  });

  it('is nothing for a line that became another', () => {
    expect(words('import {a} from "b";', 'export const c = 1;')).toBeNull();
  });
});

describe('changedWords', () => {
  it('pairs removed lines with the added ones after them, in order', () => {
    const lines = [
      line(' ', 'same'),
      line('-', 'let a = 1;'),
      line('-', 'let b = 1;'),
      line('+', 'let a = 2;'),
      line('+', 'let b = 3;'),
      line('+', 'let c = 4;'),
      line(' ', 'same'),
      line('+', 'let d = 5;'),
      line('-', 'let e = 6;'),
    ];

    const spans = changedWords(lines);

    expect(
      [...spans].map(([at, {from, to}]) => [
        at,
        lines[at]!.text.slice(from, to),
      ]),
    ).toEqual([
      [1, '1'],
      [3, '2'],
      [2, '1'],
      [4, '3'],
    ]);
  });
});
