import type {Impact, ScopePlace} from '@tukod/ui';
import {describe, expect, it} from 'vite-plus/test';
import {changedPlace, numberNow, withoutPlace, withPlace} from './scope';

const place = (module: string, impact: Impact): ScopePlace => ({
  scope: 'api',
  module,
  changes: `Changes ${module}`,
  impact,
  notes: '',
});
const HIGH = place('high', 'high');
const MEDIUM = place('medium', 'medium');
const LOW = place('low', 'low');
const ALL = [HIGH, MEDIUM, LOW];

describe('withPlace', () => {
  it('puts it after those that could break as much, and says its number', () => {
    const more = place('more', 'medium');
    expect(withPlace(ALL, more)).toEqual({
      scope: [HIGH, MEDIUM, more, LOW],
      number: 3,
    });
    expect(withPlace([], LOW)).toEqual({scope: [LOW], number: 1});
  });
});

describe('changedPlace', () => {
  it('changes only that place, where it is', () => {
    expect(changedPlace(ALL, 2, {notes: 'Shared'})).toEqual({
      scope: [HIGH, {...MEDIUM, notes: 'Shared'}, LOW],
      number: 2,
    });
  });

  it('moves it with its impact, and says its number then', () => {
    const now = {...LOW, impact: 'high' as const};
    expect(changedPlace(ALL, 3, {impact: 'high'})).toEqual({
      scope: [HIGH, now, MEDIUM],
      number: 2,
    });
  });
});

describe('withoutPlace', () => {
  it('leaves out only that one', () => {
    expect(withoutPlace(ALL, 2)).toEqual([HIGH, LOW]);
  });
});

describe('numberNow', () => {
  it('is its number while the place is still there', () => {
    expect(numberNow(ALL, 2, MEDIUM)).toBe(2);
    expect(numberNow(ALL, 2, {...MEDIUM, notes: 'Before'})).toBe(2);
  });

  it('follows the place when others come before it', () => {
    expect(numberNow([HIGH, LOW, MEDIUM], 2, MEDIUM)).toBe(3);
  });

  it('stays when the place isn’t there any more, or was never seen', () => {
    expect(numberNow([HIGH, LOW], 2, MEDIUM)).toBe(2);
    expect(numberNow(ALL, 2, undefined)).toBe(2);
  });
});
