import {describe, expect, it} from 'vite-plus/test';
import type {Column, Transition} from '@/lib/api';
import {
  cardStateOf,
  cardsByColumn,
  moveBetween,
  movesFrom,
  NO_FILTERS,
  passes,
  shownColumns,
  statusOf,
  unstarted,
} from './board';

const stamps = {createdAt: new Date(0), updatedAt: new Date(0)};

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
    ...stamps,
  };
}

function transition(
  id: string,
  from: string,
  to: string,
  trigger: Transition['trigger'] = 'manual',
): Transition {
  return {
    id,
    workflowId: 'board',
    fromColumnId: from,
    toColumnId: to,
    name: id,
    trigger,
    prompt: '',
    formLabel: null,
    before: [],
    after: [],
    ...stamps,
  };
}

const COLUMNS = [
  column('todo', 'unstarted'),
  column('doing', 'started'),
  column('review', 'started'),
  column('done', 'done'),
];
const BOARD = {
  columns: COLUMNS,
  transitions: [
    transition('start', 'todo', 'doing'),
    transition('finish', 'doing', 'review', 'agent_finished'),
    transition('approve', 'review', 'done'),
    transition('changes', 'review', 'doing'),
  ],
};

describe('cardsByColumn', () => {
  it('puts each work item’s card in its column, in their order, and every column in', () => {
    expect(
      cardsByColumn(COLUMNS, [
        {number: 4, columnId: 'todo'},
        {number: 6, columnId: 'todo'},
        {number: 3, columnId: 'doing'},
        {number: 9, columnId: null},
      ]),
    ).toEqual({todo: ['w4', 'w6'], doing: ['w3'], review: [], done: []});
  });
});

describe('moves', () => {
  it('leads out of a column only along the transitions the person takes', () => {
    expect(movesFrom(BOARD, 'review').map(t => t.id)).toEqual([
      'approve',
      'changes',
    ]);
    expect(movesFrom(BOARD, 'doing')).toEqual([]);
  });

  it('finds the transition from one column to another, if the person can take it', () => {
    expect(moveBetween(BOARD, 'todo', 'doing')?.id).toBe('start');
    expect(moveBetween(BOARD, 'doing', 'review')).toBeUndefined();
    expect(moveBetween(BOARD, 'todo', 'done')).toBeUndefined();
  });
});

describe('unstarted', () => {
  it('gives the work items in a column not started yet', () => {
    expect(
      unstarted(COLUMNS, [
        {number: 1, columnId: 'done'},
        {number: 4, columnId: 'todo'},
        {number: 3, columnId: 'doing'},
        {number: 6, columnId: 'todo'},
      ]),
    ).toEqual([4, 6]);
  });
});

describe('statusOf', () => {
  it('reads a card’s status from its one line', () => {
    const line = {about: 'note' as const, text: '', id: 'x'};
    expect(statusOf({...line, tone: 'failed'})).toBe('failed');
    expect(statusOf({...line, tone: 'needs-you'})).toBe('needs-you');
    expect(statusOf({...line, tone: 'working'})).toBe('working');
    expect(statusOf({...line, tone: 'quiet'})).toBe('idle');
    expect(statusOf(null)).toBe('idle');
  });
});

describe('cardStateOf', () => {
  type Sessions = Parameters<typeof cardStateOf>[0]['sessions'];
  const sessions = (...statuses: Array<'idle' | 'working' | 'waiting'>) =>
    statuses.map((status, at) => ({id: `s${at}`, status})) as Sessions;
  const line = (tone: 'failed' | 'needs-you' | 'working' | 'quiet') => ({
    tone,
    about: 'note' as const,
    text: '',
    id: 'x',
  });

  it('is red once something failed, even while its agent works', () => {
    expect(cardStateOf({sessions: sessions('working')}, line('failed'))).toBe(
      'failed',
    );
  });

  it('glows while one of its agents works', () => {
    expect(
      cardStateOf({sessions: sessions('idle', 'working')}, line('working')),
    ).toBe('working');
  });

  it('is still while its agents are idle or wait on you', () => {
    expect(
      cardStateOf({sessions: sessions('waiting')}, line('needs-you')),
    ).toBe('idle');
    expect(cardStateOf({sessions: []}, null)).toBe('idle');
  });
});

describe('passes', () => {
  const item = {tagIds: ['api', 'auth'], milestoneId: 'm1'};

  it('passes every card with no filters', () => {
    expect(passes(item, 'idle', NO_FILTERS)).toBe(true);
  });

  it('passes a card with any of the tags picked', () => {
    expect(passes(item, 'idle', {...NO_FILTERS, tags: ['db', 'auth']})).toBe(
      true,
    );
    expect(passes(item, 'idle', {...NO_FILTERS, tags: ['db']})).toBe(false);
  });

  it('passes a card in any of the milestones picked, or in none', () => {
    expect(passes(item, 'idle', {...NO_FILTERS, milestones: ['m1']})).toBe(
      true,
    );
    expect(passes(item, 'idle', {...NO_FILTERS, milestones: ['m2']})).toBe(
      false,
    );
    expect(
      passes({tagIds: [], milestoneId: null}, 'idle', {
        ...NO_FILTERS,
        milestones: ['none'],
      }),
    ).toBe(true);
  });

  it('passes a card with any of the statuses picked', () => {
    expect(
      passes(item, 'failed', {...NO_FILTERS, statuses: ['failed', 'working']}),
    ).toBe(true);
    expect(passes(item, 'idle', {...NO_FILTERS, statuses: ['failed']})).toBe(
      false,
    );
  });

  it('passes only a card every filter passes', () => {
    expect(
      passes(item, 'failed', {
        ...NO_FILTERS,
        tags: ['api'],
        statuses: ['working'],
      }),
    ).toBe(false);
  });
});

describe('shownColumns', () => {
  it('shows the columns picked, in the board’s order, or all of them', () => {
    expect(
      shownColumns(COLUMNS, {columns: ['done', 'todo']}).map(c => c.id),
    ).toEqual(['todo', 'done']);
    expect(shownColumns(COLUMNS, {columns: []}).map(c => c.id)).toEqual([
      'todo',
      'doing',
      'review',
      'done',
    ]);
  });
});
