import {describe, expect, it} from 'vite-plus/test';
import {ageOf, spanOf} from './age';

const NOW = new Date('2026-11-30T14:00:00Z');
const ago = (ms: number) => ageOf(new Date(NOW.getTime() - ms), NOW);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('ageOf', () => {
  it('is now under a minute, and for a time ahead of now', () => {
    expect(ago(59_999)).toBe('now');
    expect(ago(-5 * MINUTE)).toBe('now');
  });

  it('counts whole minutes under an hour', () => {
    expect(ago(MINUTE)).toBe('1m');
    expect(ago(12 * MINUTE + 59_000)).toBe('12m');
    expect(ago(59 * MINUTE)).toBe('59m');
  });

  it('counts whole hours under a day', () => {
    expect(ago(HOUR)).toBe('1h');
    expect(ago(23 * HOUR + 59 * MINUTE)).toBe('23h');
  });

  it('counts whole days under a week, then weeks under a month', () => {
    expect(ago(DAY)).toBe('1d');
    expect(ago(6 * DAY)).toBe('6d');
    expect(ago(7 * DAY)).toBe('1w');
    expect(ago(29 * DAY)).toBe('4w');
  });

  it('counts months under a year, then years', () => {
    expect(ago(30 * DAY)).toBe('1mo');
    expect(ago(364 * DAY)).toBe('12mo');
    expect(ago(365 * DAY)).toBe('1y');
    expect(ago(800 * DAY)).toBe('2y');
  });
});

describe('spanOf', () => {
  const span = (ms: number) => spanOf(new Date(NOW.getTime() - ms), NOW);

  it('is a moment under a minute', () => {
    expect(span(59_999)).toBe('a moment');
  });

  it('spells out one of a unit, and more than one', () => {
    expect(span(MINUTE)).toBe('1 minute');
    expect(span(12 * MINUTE)).toBe('12 minutes');
    expect(span(HOUR)).toBe('1 hour');
    expect(span(4 * HOUR)).toBe('4 hours');
    expect(span(3 * DAY)).toBe('3 days');
    expect(span(14 * DAY)).toBe('2 weeks');
    expect(span(95 * DAY)).toBe('3 months');
    expect(span(400 * DAY)).toBe('1 year');
  });
});
