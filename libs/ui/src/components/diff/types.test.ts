import {describe, expect, it} from 'vite-plus/test';
import {
  anchorOf,
  countOf,
  type DiffLineData,
  linesLabel,
  notedLines,
  sizeOf,
} from './types';

describe('anchorOf', () => {
  it('places a removed line’s note by its number before, any other’s by its number after', () => {
    expect(
      anchorOf({kind: 'remove', text: 'a', oldNumber: 84, newNumber: null}),
    ).toEqual({side: 'old', line: 84});
    expect(
      anchorOf({kind: 'add', text: 'b', oldNumber: null, newNumber: 85}),
    ).toEqual({side: 'new', line: 85});
    expect(
      anchorOf({kind: 'context', text: 'c', oldNumber: 90, newNumber: 91}),
    ).toEqual({side: 'new', line: 91});
  });

  it('has no place for a line without its number', () => {
    expect(
      anchorOf({kind: 'add', text: 'b', oldNumber: null, newNumber: null}),
    ).toBeNull();
  });
});

describe('notedLines', () => {
  const removed: DiffLineData = {
    kind: 'remove',
    text: '  a',
    oldNumber: 90,
    newNumber: null,
  };
  const added: DiffLineData = {
    kind: 'add',
    text: '  b',
    oldNumber: null,
    newNumber: 84,
  };
  const same: DiffLineData = {
    kind: 'context',
    text: '}',
    oldNumber: 91,
    newNumber: 85,
  };

  it('says the lines with their signs, numbered as they are after', () => {
    expect(notedLines([removed, added, same])).toEqual({
      from: {side: 'old', line: 90},
      to: {side: 'new', line: 85},
      numbers: {from: 84, to: 85},
      lines: ['-  a', '+  b', ' }'],
    });
  });

  it('numbers removed ones as they were before', () => {
    expect(notedLines([removed])).toEqual({
      from: {side: 'old', line: 90},
      to: {side: 'old', line: 90},
      numbers: {from: 90, to: 90},
      lines: ['-  a'],
    });
  });
});

describe('linesLabel', () => {
  it('names one line, or the first and last of several', () => {
    expect(linesLabel({numbers: {from: 86, to: 86}})).toBe('Line 86');
    expect(linesLabel({numbers: {from: 326, to: 332}})).toBe(
      'Lines 326 to 332',
    );
  });
});

describe('sizeOf', () => {
  it('says a size as people read it, to a tenth', () => {
    expect(sizeOf(812)).toBe('812 B');
    expect(sizeOf(18_637)).toBe('18.2 KB');
    expect(sizeOf(22_221)).toBe('21.7 KB');
    expect(sizeOf(3_565_158)).toBe('3.4 MB');
    expect(sizeOf(5 * 1024 ** 3)).toBe('5.0 GB');
  });
});

describe('countOf', () => {
  it('marks the thousands', () => {
    expect(countOf(422)).toBe('422');
    expect(countOf(1315)).toBe('1,315');
    expect(countOf(1_247_000)).toBe('1,247,000');
  });
});
