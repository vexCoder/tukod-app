import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {useReview} from './review-store';

const initial = useReview.getState();

beforeEach(() => {
  useReview.setState(initial, true);
});

describe('useReview', () => {
  it('remembers what was done to a file for its version, by task', () => {
    const {remember} = useReview.getState();
    remember('task-1', 'W1:src/a.ts', 'v1', {collapsed: true});
    remember('task-1', 'W1:src/a.ts', 'v1', {unfolded: true});
    remember('task-1', 'whole:src/a.ts', 'v9', {collapsed: true});
    remember('task-2', 'W1:src/a.ts', 'v1', {unfolded: true});

    expect(useReview.getState().folds).toEqual({
      'task-1': {
        'W1:src/a.ts': {fingerprint: 'v1', collapsed: true, unfolded: true},
        'whole:src/a.ts': {fingerprint: 'v9', collapsed: true},
      },
      'task-2': {'W1:src/a.ts': {fingerprint: 'v1', unfolded: true}},
    });
    remember('task-1', 'W1:src/a.ts', 'v2', {collapsed: false});
    expect(useReview.getState().folds['task-1']!['W1:src/a.ts']).toEqual({
      fingerprint: 'v2',
      collapsed: false,
    });
  });
});
