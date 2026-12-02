import {describe, expect, it} from 'vite-plus/test';
import {anchorOf, countOf, sizeOf} from './types';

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
