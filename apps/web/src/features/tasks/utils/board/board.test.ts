import {describe, expect, it} from 'vite-plus/test';
import type {
  Column,
  NodePort,
  Wire,
  WorkflowAgent,
  WorkflowNode,
} from '@/lib/api';
import {
  cardStateOf,
  cardsByColumn,
  NO_FILTERS,
  passes,
  refusalWords,
  shownColumns,
  statusOf,
  unstarted,
  workersOf,
} from './board';

const stamps = {createdAt: new Date(0), updatedAt: new Date(0)};

function column(id: string, category: Column['category']): Column {
  return {
    id,
    workflowId: 'board',
    name: id,
    position: 0,
    category,
    color: 'gray',
    ...stamps,
  };
}

const COLUMNS = [
  column('todo', 'unstarted'),
  column('doing', 'started'),
  column('review', 'started'),
  column('done', 'done'),
];

function agent(id: string, name: string): WorkflowAgent {
  return {
    id,
    workflowId: 'board',
    position: 1,
    name,
    agent: 'claude-code',
    mode: 'auto',
    model: null,
    effort: null,
    scope: 'item',
    instructions: '',
    forkFromAgentId: null,
    ...stamps,
  };
}

function node(
  id: string,
  type: string,
  config: Record<string, unknown> = {},
): WorkflowNode {
  const kind =
    type === 'send' || type === 'move' || type === 'refuse'
      ? 'action'
      : type.endsWith('_is') || type === 'column_has_room'
        ? 'condition'
        : 'event';
  return {
    id,
    workflowId: 'board',
    kind,
    type,
    config,
    x: 0,
    y: 0,
    ...stamps,
  } as WorkflowNode;
}

function wire(from: string, port: NodePort, to: string): Wire {
  return {
    id: `${from}-${port}-${to}`,
    workflowId: 'board',
    fromNodeId: from,
    fromPort: port,
    toNodeId: to,
    ...stamps,
  };
}

const AGENTS = [agent('build', 'Build'), agent('reviewer', 'Reviewer')];

/** The default workflow's graph (handover §6, The default workflow). */
const DEFAULT = {
  agents: AGENTS,
  nodes: [
    node('start', 'start', {columnId: 'todo'}),
    node('start-move', 'move', {columnId: 'doing', target: 'this'}),
    node('moved', 'item_moved'),
    node('into-doing', 'column_is', {columnId: 'doing', which: 'to'}),
    node('do-it', 'send', {agentId: 'build', text: 'Do this item'}),
    node('finished', 'session_finished'),
    node('in-doing', 'column_is', {columnId: 'doing', which: 'in'}),
    node('to-done', 'move', {columnId: 'done', target: 'this'}),
    node('moved-done', 'item_moved'),
    node('into-done', 'column_is', {columnId: 'done', which: 'to'}),
    node('hand-over', 'send', {agentId: 'build', text: 'Hand over'}),
  ],
  wires: [
    wire('start', 'out', 'start-move'),
    wire('moved', 'out', 'into-doing'),
    wire('into-doing', 'true', 'do-it'),
    wire('finished', 'out', 'in-doing'),
    wire('in-doing', 'true', 'to-done'),
    wire('moved-done', 'out', 'into-done'),
    wire('into-done', 'true', 'hand-over'),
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

describe('workersOf', () => {
  it('has the default’s Build working In progress and Done, where a Send follows a move in, and nobody To do', () => {
    expect(Object.fromEntries(workersOf(DEFAULT))).toEqual({
      doing: 'Build',
      done: 'Build',
    });
  });

  it('follows a Send past more conditions after the move in, like Column has room', () => {
    const board = {
      agents: AGENTS,
      nodes: [
        node('moved', 'item_moved'),
        node('into-review', 'column_is', {columnId: 'review', which: 'to'}),
        node('room', 'column_has_room', {columnId: 'review', max: 3}),
        node('review-it', 'send', {agentId: 'reviewer', text: 'Review it'}),
      ],
      wires: [
        wire('moved', 'out', 'into-review'),
        wire('into-review', 'true', 'room'),
        wire('room', 'true', 'review-it'),
      ],
    };

    expect(Object.fromEntries(workersOf(board))).toEqual({review: 'Reviewer'});
  });

  it('counts no Send on a move’s false side, after a column it’s in rather than moving to, or to an agent the board hasn’t', () => {
    const board = {
      agents: AGENTS,
      nodes: [
        node('moved', 'item_moved'),
        node('into-review', 'column_is', {columnId: 'review', which: 'to'}),
        node('not-review', 'send', {agentId: 'build', text: 'Not review'}),
        node('in-doing', 'column_is', {columnId: 'doing', which: 'in'}),
        node('still', 'send', {agentId: 'build', text: 'Still here'}),
        node('into-done', 'column_is', {columnId: 'done', which: 'to'}),
        node('nobody', 'send', {agentId: 'gone', text: 'To nobody'}),
      ],
      wires: [
        wire('moved', 'out', 'into-review'),
        wire('into-review', 'false', 'not-review'),
        wire('moved', 'out', 'in-doing'),
        wire('in-doing', 'true', 'still'),
        wire('moved', 'out', 'into-done'),
        wire('into-done', 'true', 'nobody'),
      ],
    };

    expect(workersOf(board).size).toBe(0);
  });

  it('keeps the first Send’s agent when several follow a move into the same column', () => {
    const board = {
      agents: AGENTS,
      nodes: [
        node('moved', 'item_moved'),
        node('into-review', 'column_is', {columnId: 'review', which: 'to'}),
        node('first', 'send', {agentId: 'reviewer', text: 'Review it'}),
        node('second', 'send', {agentId: 'build', text: 'Look too'}),
      ],
      wires: [
        wire('moved', 'out', 'into-review'),
        wire('into-review', 'true', 'first'),
        wire('first', 'out', 'second'),
      ],
    };

    expect(Object.fromEntries(workersOf(board))).toEqual({review: 'Reviewer'});
  });

  it('goes round a loop in the graph without going round forever', () => {
    const board = {
      agents: AGENTS,
      nodes: [
        node('moved', 'item_moved'),
        node('into-doing', 'column_is', {columnId: 'doing', which: 'to'}),
        node('a', 'move', {columnId: 'doing'}),
        node('b', 'send', {agentId: 'build', text: 'Go'}),
      ],
      wires: [
        wire('moved', 'out', 'into-doing'),
        wire('into-doing', 'true', 'a'),
        wire('a', 'out', 'b'),
        wire('b', 'out', 'a'),
      ],
    };

    expect(Object.fromEntries(workersOf(board))).toEqual({doing: 'Build'});
  });
});

describe('refusalWords', () => {
  it('says a refused move on the column, the card and the toast, as the hand-over words them', () => {
    expect(refusalWords(4, 'In progress', '3 at a time')).toEqual({
      chip: 'Won’t take W4: 3 at a time',
      line: 'Move to In progress refused: 3 at a time',
      toast: 'W4 can’t move to In progress: 3 at a time.',
    });
  });

  it('trims the reason, and doesn’t stop the toast twice', () => {
    expect(
      refusalWords(2, 'Review', '  it takes 3 items at a time.  ').toast,
    ).toBe('W2 can’t move to Review: it takes 3 items at a time.');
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
