import {describe, expect, it} from 'vite-plus/test';
import {
  envLines,
  isLineName,
  withLine,
  withNewLine,
  withoutLine,
} from './lines';

const FILE = `# The database
DB_HOST=localhost
export DB_PASS = "a #b" # rotated monthly

EMPTY=
KEY='-----BEGIN-----
abc=1
-----END-----'
URL=http://x/?a=1#top # where
not a line
`;

describe('envLines', () => {
  it('reads each name with its value: without its quotes, over lines, and without a comment after it', () => {
    expect(envLines(FILE)).toEqual([
      {name: 'DB_HOST', value: 'localhost'},
      {name: 'DB_PASS', value: 'a #b'},
      {name: 'EMPTY', value: ''},
      {name: 'KEY', value: '-----BEGIN-----\nabc=1\n-----END-----'},
      {name: 'URL', value: 'http://x/?a=1#top'},
    ]);
  });

  it('reads one with Windows line breaks, and nothing in an empty one', () => {
    expect(envLines('A=1\r\nB="2"\r\n')).toEqual([
      {name: 'A', value: '1'},
      {name: 'B', value: '2'},
    ]);
    expect(envLines('')).toEqual([]);
  });

  it('takes a quote that never closes as part of the value', () => {
    expect(envLines('A="1\nB=2')).toEqual([
      {name: 'A', value: '"1'},
      {name: 'B', value: '2'},
    ]);
  });
});

describe('withLine', () => {
  it('changes only that line, keeping its quotes and its comment', () => {
    expect(withLine(FILE, 1, {name: 'DB_PASSWORD', value: 'new'})).toBe(
      FILE.replace(
        'export DB_PASS = "a #b" # rotated',
        'export DB_PASSWORD = "new" # rotated',
      ),
    );
    expect(withLine(FILE, 4, {name: 'URL', value: 'http://y'})).toBe(
      FILE.replace('http://x/?a=1#top', 'http://y'),
    );
  });

  it('puts a value over several lines in place of itself', () => {
    expect(withLine(FILE, 3, {name: 'KEY', value: 'short'})).toBe(
      FILE.replace(/'-----BEGIN[^']*'/, "'short'"),
    );
  });

  it('leaves the file as it was when nothing in the line changed', () => {
    for (const [at, line] of envLines(FILE).entries()) {
      expect(withLine(FILE, at, line)).toBe(FILE);
    }
  });
});

describe('withNewLine', () => {
  it('goes last, on a line of its own', () => {
    expect(withNewLine('', {name: 'A', value: '1'})).toBe('A=1\n');
    expect(withNewLine('A=1', {name: 'B', value: ''})).toBe('A=1\nB=\n');
    expect(withNewLine('A=1\r\n', {name: 'B', value: '2'})).toBe(
      'A=1\r\nB=2\r\n',
    );
  });

  it.each([
    ['a b', 'a b'],
    ['a#b', '"a#b"'],
    [' a', '" a"'],
    ['"a"', `'"a"'`],
    ['a\nb', '"a\nb"'],
    ['#$x', "'#$x'"],
    ['C:\\new', 'C:\\new'],
  ])('writes %j as %s, and reads it back the same', (value, written) => {
    const text = withNewLine('', {name: 'A', value});
    expect(text).toBe(`A=${written}\n`);
    expect(envLines(text)).toEqual([{name: 'A', value}]);
  });
});

it('withoutLine takes only that line out', () => {
  expect(withoutLine(FILE, 0)).toBe(FILE.replace('DB_HOST=localhost\n', ''));
  expect(withoutLine('A=1\r\nB=2\r\nC=3\r\n', 1)).toBe('A=1\r\nC=3\r\n');
});

it('isLineName takes what a .env name can be', () => {
  expect(['DB_HOST', '_a', 'a.b-1'].every(isLineName)).toBe(true);
  expect(['', '1A', 'A B', 'A=', '#A'].some(isLineName)).toBe(false);
});
