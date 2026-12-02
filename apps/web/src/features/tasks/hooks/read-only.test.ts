import {describe, expect, it} from 'vite-plus/test';
import {lockedBy} from './read-only';

const at = new Date('2026-12-02T09:30:00Z');

describe('lockedBy', () => {
  it('leaves an open task free to change', () => {
    expect(lockedBy({cancelledAt: null, approvedAt: null})).toBeNull();
  });

  it('locks a cancelled task, and an approved one, saying which', () => {
    expect(lockedBy({cancelledAt: at, approvedAt: null})).toBe('cancelled');
    expect(lockedBy({cancelledAt: null, approvedAt: at})).toBe('approved');
  });

  it('says cancelled for a task that is both, as that is what can be undone', () => {
    expect(lockedBy({cancelledAt: at, approvedAt: at})).toBe('cancelled');
  });
});
