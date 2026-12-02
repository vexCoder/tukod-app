import {describe, expect, it} from 'vite-plus/test';
import type {Workflow} from '@/lib/api';
import {
  agentSession as session,
  boardColumn as column,
  boardItem as item,
} from '../../testing/records';
import {columnOf, sessionOf, turnEnded, unstarted} from './work-items';

const at = new Date('2026-11-30T14:04:00');

const board: Workflow = {
  workflow: {
    id: 'board',
    name: 'Default',
    taskId: 'task-1',
    copiedFromId: null,
    createdAt: at,
    updatedAt: at,
  },
  columns: [
    column('todo', 'unstarted'),
    column('doing', 'started'),
    column('done', 'done'),
  ],
  agents: [],
  nodes: [],
  wires: [],
};

describe('sessionOf', () => {
  it('is waiting when any of its agents waits on the person, before working', () => {
    expect(
      sessionOf(
        item(1, {
          sessions: [session('a', 'working'), session('b', 'waiting')],
        }),
      ),
    ).toBe('waiting');
  });

  it('is working when any of its agents works, and idle otherwise', () => {
    expect(
      sessionOf(
        item(1, {sessions: [session('a', 'idle'), session('b', 'working')]}),
      ),
    ).toBe('working');
    expect(sessionOf(item(1, {sessions: [session('a', 'idle')]}))).toBe('idle');
    expect(sessionOf(item(1))).toBe('idle');
  });
});

describe('columnOf', () => {
  it('is the board column the work item is in, or null for none', () => {
    expect(columnOf(item(1, {columnId: 'doing'}), board)?.id).toBe('doing');
    expect(columnOf(item(1), board)).toBeNull();
    expect(columnOf(item(1, {columnId: 'doing'}), null)).toBeNull();
  });
});

describe('unstarted', () => {
  it('is the work items in a column not started yet, by number', () => {
    expect(
      unstarted(
        [
          item(3, {columnId: 'todo'}),
          item(1, {columnId: 'doing'}),
          item(2, {columnId: 'todo'}),
          item(4, {columnId: 'done'}),
          item(5),
        ],
        board,
      ),
    ).toEqual([2, 3]);
  });
});

describe('turnEnded', () => {
  it('is true when an agent that was working or waiting is idle now', () => {
    expect(
      turnEnded(
        [item(1, {sessions: [session('a', 'working')]})],
        [item(1, {sessions: [session('a', 'idle')]})],
      ),
    ).toBe(true);
    expect(
      turnEnded(
        [item(1, {sessions: [session('a', 'waiting')]})],
        [item(1, {sessions: [session('a', 'idle')]})],
      ),
    ).toBe(true);
  });

  it('is false while it works, and for an agent that was idle already', () => {
    expect(
      turnEnded(
        [item(1, {sessions: [session('a', 'idle')]})],
        [
          item(1, {
            sessions: [session('a', 'idle'), session('b', 'working')],
          }),
        ],
      ),
    ).toBe(false);
    expect(
      turnEnded(
        [item(1, {sessions: [session('a', 'working')]})],
        [item(1, {sessions: [session('a', 'waiting')]})],
      ),
    ).toBe(false);
  });
});
