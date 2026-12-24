import {describe, expect, it} from 'vite-plus/test';
import {changedSince} from './told';

describe('changedSince', () => {
  it('says each line that changed or is new as it is now, and each that is gone', () => {
    expect(
      changedSince(
        {
          'task.title': 'Title: Sessions',
          'task.overview': 'Overview: Keep them',
          W1: 'W1: Table',
          'rule.xero': 'The rule Xero: never call it',
        },
        {
          'task.title': 'Title: Sessions',
          'task.overview': 'Overview: Keep them for good',
          W1: 'W1: Table',
          W2: 'W2: Index',
        },
      ),
    ).toBe(
      [
        'Changed since last time:',
        '- Overview: Keep them for good',
        '- W2: Index',
        '- No longer so: The rule Xero: never call it',
      ].join('\n'),
    );
  });

  it('says what was asked to change in a work item, but not that it was seen to', () => {
    const before = {W1: 'W1: Table'};
    const asked = {...before, 'W1.request': 'W1, to change: Name it users'};

    expect(changedSince(before, asked)).toBe(
      'Changed since last time:\n- W1, to change: Name it users',
    );
    expect(changedSince(asked, before)).toBeNull();
    expect(changedSince(asked, {})).toBe(
      'Changed since last time:\n- No longer so: W1: Table',
    );
  });

  it('is nothing when nothing changed', () => {
    expect(changedSince({}, {})).toBeNull();
    expect(changedSince({a: 'One', b: 'Two'}, {b: 'Two', a: 'One'})).toBeNull();
  });
});
