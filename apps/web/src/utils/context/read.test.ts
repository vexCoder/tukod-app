import {describe, expect, it} from 'vite-plus/test';
import {isStale, readAgo} from './read';

const now = new Date(2026, 10, 30, 12, 0);
const before = (minutes: number) => new Date(now.getTime() - minutes * 60_000);

describe('readAgo', () => {
  it('says how long ago, in the largest whole unit', () => {
    expect(readAgo(before(0), now)).toBe('just now');
    expect(readAgo(before(0.5), now)).toBe('just now');
    expect(readAgo(before(3), now)).toBe('3 min ago');
    expect(readAgo(before(59), now)).toBe('59 min ago');
    expect(readAgo(before(120), now)).toBe('2 h ago');
    expect(readAgo(before(23 * 60 + 59), now)).toBe('23 h ago');
    expect(readAgo(before(4 * 24 * 60), now)).toBe('4 d ago');
  });
});

describe('isStale', () => {
  it('is old from half an hour on', () => {
    expect(isStale(before(29), now)).toBe(false);
    expect(isStale(before(30), now)).toBe(true);
    expect(isStale(before(120), now)).toBe(true);
  });
});
