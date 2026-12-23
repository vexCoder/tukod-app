import {describe, expect, it} from 'vite-plus/test';
import {lockedBy} from './read-only';

const at = new Date('2026-12-02T09:30:00Z');
const open = {cancelledAt: null, archivedAt: null, cleaning: null};

describe('lockedBy', () => {
  it('leaves an open task free to change', () => {
    expect(lockedBy(open)).toBeNull();
  });

  it('locks a cancelled task, and an archived one, saying which', () => {
    expect(lockedBy({...open, cancelledAt: at})).toBe('cancelled');
    expect(lockedBy({...open, archivedAt: at})).toBe('archived');
  });

  it('says archived for a task that is both, as it can’t come back', () => {
    expect(lockedBy({...open, cancelledAt: at, archivedAt: at})).toBe(
      'archived',
    );
  });

  it('locks one while it is archived or deleted, and frees it when that failed', () => {
    for (const kind of ['archive', 'delete'] as const) {
      expect(lockedBy({...open, cleaning: {kind, error: null}})).toBe(
        'cleaning',
      );
      expect(lockedBy({...open, cleaning: {kind, error: 'In use.'}})).toBe(
        null,
      );
    }
  });
});
