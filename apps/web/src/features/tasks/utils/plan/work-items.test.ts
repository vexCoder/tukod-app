import {describe, expect, it} from 'vite-plus/test';
import type {BoardWorkItem, Column, SessionStatus, Workflow} from '@/lib/api';
import {
  columnOf,
  movedOrApproved,
  sessionOf,
  turnEnded,
  unstarted,
} from './work-items';

const at = new Date('2026-11-30T14:04:00');

function session(id: string, status: SessionStatus) {
  return {
    id,
    projectId: 'project-1',
    workItemId: 'item-1',
    columnId: null,
    agent: 'claude-code',
    agentSessionId: null,
    status,
    queued: [],
    createdAt: at,
    updatedAt: at,
  };
}

function item(
  number: number,
  fields: Partial<BoardWorkItem> = {},
): BoardWorkItem {
  return {
    id: `item-${number}`,
    taskId: 'task-1',
    number,
    title: `W${number}`,
    description: '',
    columnId: null,
    milestoneId: null,
    goalIds: [],
    tagIds: [],
    approvedAt: null,
    outcome: null,
    pendingTransitionId: null,
    createdAt: at,
    updatedAt: at,
    sessions: [],
    failure: null,
    tests: {passed: 0, total: 0},
    ...fields,
  };
}

function column(id: string, category: Column['category']): Column {
  return {
    id,
    workflowId: 'board',
    name: id,
    position: 0,
    x: 0,
    y: 0,
    kind: 'manual',
    category,
    color: 'gray',
    prompt: '',
    canEdit: false,
    session: 'item',
    onEnter: [],
    onLeave: [],
    createdAt: at,
    updatedAt: at,
  };
}

const board: Workflow = {
  workflow: {
    id: 'board',
    name: 'Default',
    taskId: 'task-1',
    createdAt: at,
    updatedAt: at,
  },
  columns: [
    column('todo', 'unstarted'),
    column('doing', 'started'),
    column('done', 'done'),
  ],
  transitions: [],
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

describe('movedOrApproved', () => {
  const before = [
    item(1, {columnId: 'todo'}),
    item(2, {columnId: 'doing', approvedAt: at}),
  ];

  it('is true when a work item moves, is approved or not, or comes or goes', () => {
    expect(
      movedOrApproved(before, [
        item(1, {columnId: 'doing'}),
        item(2, {columnId: 'doing', approvedAt: at}),
      ]),
    ).toBe(true);
    expect(
      movedOrApproved(before, [
        item(1, {columnId: 'todo', approvedAt: at}),
        item(2, {columnId: 'doing', approvedAt: at}),
      ]),
    ).toBe(true);
    expect(
      movedOrApproved(before, [
        item(1, {columnId: 'todo'}),
        item(2, {columnId: 'doing'}),
      ]),
    ).toBe(true);
    expect(movedOrApproved(before, [before[0]!])).toBe(true);
    expect(
      movedOrApproved(before, [before[0]!, item(3, {columnId: 'todo'})]),
    ).toBe(true);
  });

  it('is false when only their words or agents changed', () => {
    expect(
      movedOrApproved(before, [
        item(1, {
          columnId: 'todo',
          title: 'Renamed',
          sessions: [session('a', 'working')],
        }),
        item(2, {columnId: 'doing', approvedAt: new Date()}),
      ]),
    ).toBe(false);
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
