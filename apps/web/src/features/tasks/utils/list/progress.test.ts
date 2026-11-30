import {describe, expect, it} from 'vite-plus/test';
import {
  firstFailure,
  lastChange,
  movedOn,
  progressOf,
  sessionsChanged,
  watchedSession,
} from './progress';

const COLUMNS = [
  {id: 'todo', category: 'unstarted'},
  {id: 'doing', category: 'started'},
  {id: 'review', category: 'started'},
  {id: 'done', category: 'done'},
] as const;

const at = (iso: string) => new Date(iso);

describe('progressOf', () => {
  it('counts the work items in a done column or approved as done', () => {
    expect(
      progressOf(
        [
          {columnId: 'todo', approvedAt: null},
          {columnId: 'doing', approvedAt: null},
          {columnId: 'done', approvedAt: null},
          {columnId: 'done', approvedAt: at('2026-11-01')},
          {columnId: 'review', approvedAt: at('2026-11-02')},
          {columnId: null, approvedAt: null},
        ],
        COLUMNS,
      ),
    ).toEqual({done: 3, total: 6, awaitingOk: 1});
  });

  it('has the done ones not yet approved wait for the person’s OK', () => {
    expect(
      progressOf(
        [
          {columnId: 'done', approvedAt: null},
          {columnId: 'done', approvedAt: null},
          {columnId: 'done', approvedAt: null},
        ],
        COLUMNS,
      ),
    ).toEqual({done: 3, total: 3, awaitingOk: 3});
  });

  it('is nothing done of none for a task with no work items', () => {
    expect(progressOf([], COLUMNS)).toEqual({done: 0, total: 0, awaitingOk: 0});
  });

  it('counts none in a done column when the task has no board', () => {
    expect(progressOf([{columnId: null, approvedAt: null}], [])).toEqual({
      done: 0,
      total: 1,
      awaitingOk: 0,
    });
  });
});

describe('movedOn', () => {
  const items = [
    {id: 'w1', columnId: 'todo', approvedAt: null},
    {id: 'w2', columnId: 'done', approvedAt: at('2026-11-01')},
  ];

  it('is false when every work item is where it was, approved as it was', () => {
    expect(
      movedOn(
        items,
        items.map(i => ({...i})),
      ),
    ).toBe(false);
    expect(
      movedOn(items, [items[0]!, {...items[1]!, approvedAt: at('2026-11-01')}]),
    ).toBe(false);
  });

  it('is true when a work item moved column', () => {
    expect(movedOn(items, [{...items[0]!, columnId: 'doing'}, items[1]!])).toBe(
      true,
    );
  });

  it('is true when a work item was approved, or no longer is', () => {
    expect(
      movedOn(items, [{...items[0]!, approvedAt: at('2026-11-03')}, items[1]!]),
    ).toBe(true);
    expect(movedOn(items, [items[0]!, {...items[1]!, approvedAt: null}])).toBe(
      true,
    );
  });

  it('is true when a work item came or went', () => {
    expect(movedOn(items, [items[0]!])).toBe(true);
    expect(movedOn(items, [items[0]!, {...items[1]!, id: 'w3'}])).toBe(true);
  });
});

describe('sessionsChanged', () => {
  const items = [
    {id: 'w1', sessions: [{id: 's1', status: 'working' as const}]},
    {id: 'w2', sessions: [{id: 's2', status: 'idle' as const}]},
  ];

  it('is false when every session does what it did', () => {
    expect(sessionsChanged(items, structuredClone(items))).toBe(false);
  });

  it('is true when a session started, stopped or began to wait', () => {
    expect(
      sessionsChanged(items, [
        {id: 'w1', sessions: [{id: 's1', status: 'waiting'}]},
        items[1]!,
      ]),
    ).toBe(true);
    expect(
      sessionsChanged(items, [
        items[0]!,
        {
          id: 'w2',
          sessions: [
            {id: 's2', status: 'idle'},
            {id: 's3', status: 'working'},
          ],
        },
      ]),
    ).toBe(true);
  });
});

describe('firstFailure', () => {
  it('gives what went wrong with a work item’s last move, the first by number whose did', () => {
    const refused = {
      message: 'T2 has not passed.',
      at: at('2026-11-30T12:00Z'),
    };
    const failed = {message: 'Q1 is open.', at: at('2026-11-30T12:05Z')};

    expect(
      firstFailure([
        {number: 4, failure: failed},
        {number: 1, failure: null},
        {number: 3, failure: refused},
      ]),
    ).toEqual({number: 3, message: 'T2 has not passed.', at: refused.at});
  });

  it('is null while no work item’s last move went wrong', () => {
    expect(firstFailure([{number: 1, failure: null}])).toBeNull();
    expect(firstFailure([])).toBeNull();
  });
});

describe('watchedSession', () => {
  it('follows a session waiting on the person before one working', () => {
    expect(
      watchedSession([
        {number: 1, sessions: [{id: 's1', status: 'working'}]},
        {number: 2, sessions: [{id: 's2', status: 'waiting'}]},
      ]),
    ).toEqual({sessionId: 's2', number: 2, status: 'waiting'});
  });

  it('follows the first by work item number', () => {
    expect(
      watchedSession([
        {number: 3, sessions: [{id: 's3', status: 'working'}]},
        {number: 1, sessions: [{id: 's0', status: 'idle'}]},
        {
          number: 2,
          sessions: [
            {id: 's1', status: 'idle'},
            {id: 's2', status: 'working'},
          ],
        },
      ]),
    ).toEqual({sessionId: 's2', number: 2, status: 'working'});
  });

  it('follows none while every agent is idle', () => {
    expect(
      watchedSession([
        {number: 1, sessions: [{id: 's1', status: 'idle'}]},
        {number: 2, sessions: []},
      ]),
    ).toBeNull();
  });
});

describe('lastChange', () => {
  it('is the latest change to the task, its work items or its questions', () => {
    expect(
      lastChange(
        {updatedAt: at('2026-11-01T10:00:00Z')},
        [
          {updatedAt: at('2026-11-03T10:00:00Z')},
          {updatedAt: at('2026-11-02T10:00:00Z')},
        ],
        [{updatedAt: at('2026-11-02T12:00:00Z')}],
      ),
    ).toEqual(at('2026-11-03T10:00:00Z'));
    expect(
      lastChange(
        {updatedAt: at('2026-11-01T10:00:00Z')},
        [],
        [{updatedAt: at('2026-11-04T10:00:00Z')}],
      ),
    ).toEqual(at('2026-11-04T10:00:00Z'));
  });

  it('is the task’s own change when it has nothing else', () => {
    expect(lastChange({updatedAt: at('2026-11-01T10:00:00Z')}, [], [])).toEqual(
      at('2026-11-01T10:00:00Z'),
    );
  });
});
