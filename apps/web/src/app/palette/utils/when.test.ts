import {describe, expect, it} from 'vite-plus/test';
import {whenOf} from './when';

/** A Thursday. */
const NOW = new Date(2026, 11, 24, 0, 30);

describe('whenOf', () => {
  it.each([
    [new Date(2026, 11, 24, 0, 5), '00:05'],
    [new Date(2026, 11, 23, 23, 50), 'Wed'],
    [new Date(2026, 11, 18, 8), 'Fri'],
    [new Date(2026, 11, 17, 8), '17 Dec'],
    [new Date(2025, 9, 3), '3 Oct 2025'],
  ])('says %s as %j', (at, says) => {
    expect(whenOf(at, NOW)).toBe(says);
  });
});
