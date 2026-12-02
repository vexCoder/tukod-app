import {describe, expect, it} from 'vite-plus/test';
import type {BoardWorkItem, Chat, WorkItemEvent} from '@/lib/api';
import {agent, column, node, TYPES, wire, workflow} from '../testing/fixtures';
import {followOf, inOrder, nextOf, roundsOf, runsOf, stepsOf} from './run';

const whole = workflow({
  taskId: 't1',
  columns: [
    column('todo', {name: 'To do', category: 'unstarted'}),
    column('doing', {name: 'In progress'}),
    column('done', {name: 'Done', category: 'done'}),
  ],
  agents: [agent('build', {name: 'Build'})],
  nodes: [
    node('start', 'start'),
    node('first-move', 'move', {columnId: 'doing'}),
    node('moved', 'item_moved'),
    node('into', 'column_is', {columnId: 'doing', which: 'to'}),
    node('do', 'send', {agentId: 'build', text: 'Do it'}),
    node('finished', 'session_finished'),
    node('in', 'column_is', {columnId: 'doing'}),
    node('to-done', 'move', {columnId: 'done'}),
  ],
  wires: [
    wire('w0', 'start', 'first-move'),
    wire('w1', 'moved', 'into'),
    wire('w2', 'into', 'do', 'true'),
    wire('w3', 'finished', 'in'),
    wire('w4', 'in', 'to-done', 'true'),
  ],
});

let seq = 0;
function logged(
  type: string,
  data: unknown,
  at: string,
  author = 'tukod',
): WorkItemEvent {
  seq += 1;
  return {
    id: `e${seq}`,
    sessionId: 's1',
    seq,
    createdAt: new Date(`2026-12-02T${at}:00`),
    type,
    data,
    workItemId: 'i2',
    author,
  } as WorkItemEvent;
}

const ran = (event: string, nodes: string[], at: string) =>
  logged('workflow_ran', {event, nodes}, at);
const sent = (nodeId: string, text: string, at: string) =>
  logged('prompt', {text, source: {from: 'Workflow', nodeId}}, at, 'Build');

function session(status: Chat['status']): Chat {
  return {id: 's1', agentId: 'build', status, queued: []} as unknown as Chat;
}

function item(fields: Partial<BoardWorkItem> = {}): BoardWorkItem {
  return {
    id: 'i2',
    taskId: 't1',
    number: 2,
    title: 'Users table',
    sessions: [],
    held: null,
    ...fields,
  } as BoardWorkItem;
}

// As the runner logs them: an inner chain set off by a Move is logged before
// the chain that moved it.
const events = [
  sent('do', 'Do it', '14:02'),
  ran('item_moved', ['moved', 'into', 'do'], '14:02'),
  ran('start', ['start', 'first-move'], '14:02'),
];

describe('runsOf', () => {
  it('reads each chain the runner logged, leaving out anything else', () => {
    expect(
      runsOf([...events, logged('workflow_ran', {nodes: 'nope'}, '14:03')]),
    ).toEqual([
      {
        at: new Date('2026-12-02T14:02:00'),
        event: 'item_moved',
        nodes: ['moved', 'into', 'do'],
      },
      {
        at: new Date('2026-12-02T14:02:00'),
        event: 'start',
        nodes: ['start', 'first-move'],
      },
    ]);
  });
});

describe('inOrder', () => {
  it('puts each chain a Move set off after the chain that moved, however deep', () => {
    const outer = ran('start', ['start', 'first-move'], '14:02');
    const inner = ran('item_moved', ['moved', 'into', 'do'], '14:02');
    const middle = ran('item_moved', ['moved', 'in', 'to-done'], '14:02');
    const later = ran('session_finished', ['finished', 'in'], '14:05');

    expect(
      inOrder(runsOf([inner, middle, outer, later]), whole).map(
        r => r.nodes[0],
      ),
    ).toEqual(['start', 'moved', 'moved', 'finished']);
    expect(
      inOrder(runsOf([inner, middle, outer]), whole).map(r => r.nodes.at(-1)),
    ).toEqual(['first-move', 'to-done', 'do']);
  });

  it('keeps chains that didn’t set each other off as they were logged', () => {
    const a = ran('session_finished', ['finished', 'in'], '14:01');
    const b = ran('start', ['start', 'first-move'], '14:02');

    expect(inOrder(runsOf([a, b]), whole).map(r => r.event)).toEqual([
      'session_finished',
      'start',
    ]);
  });
});

describe('followOf', () => {
  it('lights the nodes its chains passed, and the wires they went along', () => {
    const follow = followOf(item(), events, whole);

    expect([...follow.nodes].sort()).toEqual([
      'do',
      'first-move',
      'into',
      'moved',
      'start',
    ]);
    expect([...follow.wires].sort()).toEqual(['w0', 'w1', 'w2']);
  });

  it('puts it at the Send whose agent is working on it, and says so', () => {
    const follow = followOf(
      item({sessions: [session('working')]}),
      events,
      whole,
    );

    expect(follow.here).toBe('do');
    expect(follow.hereText).toBe('W2 is here · Build is working');
    expect(follow.stopped).toBeNull();
  });

  it('says when that agent is waiting on you', () => {
    const follow = followOf(
      item({sessions: [session('waiting')]}),
      events,
      whole,
    );

    expect(follow.hereText).toBe('W2 is here · Build is waiting on you');
  });

  it('puts it where its last chain ended while no agent works', () => {
    const later = [
      ...events,
      ran('session_finished', ['finished', 'in'], '14:20'),
    ];
    const follow = followOf(item({sessions: [session('idle')]}), later, whole);

    expect(follow.here).toBe('in');
    expect(follow.hereText).toBe('W2 is here');
  });

  it('puts it where the chain its last Move set off ended, though that was logged first', () => {
    const moved = [
      ran('item_moved', ['moved', 'into'], '14:10'),
      ran('session_finished', ['finished', 'in', 'to-done'], '14:10'),
    ];

    expect(
      followOf(item({sessions: [session('idle')]}), moved, whole).here,
    ).toBe('into');
  });

  it('holds it at the Send a stopped loop holds, after the rounds its stop logged', () => {
    const stopped = [
      ...events,
      logged('loop_stopped', {agent: 'Build', rounds: 7}, '14:30'),
    ];
    const follow = followOf(
      item({
        held: {
          nodeId: 'do',
          agentId: 'build',
          text: 'Do it',
          at: '2026-12-02T14:30:00Z',
        },
      }),
      stopped,
      whole,
    );

    expect([follow.here, follow.stopped, follow.rounds]).toEqual([
      'do',
      'do',
      7,
    ]);
    expect(
      followOf(
        item({held: {nodeId: 'do', agentId: 'build', text: '', at: ''}}),
        events,
        whole,
      ).rounds,
    ).toBe(5);
  });

  it('is nowhere before anything ran', () => {
    expect(followOf(item(), [], whole)).toMatchObject({
      here: null,
      nodes: new Set(),
      wires: new Set(),
    });
  });
});

describe('stepsOf', () => {
  it('lists each node of each chain at its time, then where the item is now', () => {
    const follow = followOf(
      item({sessions: [session('working')]}),
      events,
      whole,
    );

    expect(stepsOf(runsOf(events), follow, whole, TYPES)).toEqual([
      {time: '14:02', kind: 'event', name: 'Start'},
      {time: '14:02', kind: 'action', name: 'Move → In progress'},
      {time: '14:02', kind: 'event', name: 'On item moved'},
      {time: '14:02', kind: 'condition', name: 'Column is: In progress'},
      {time: '14:02', kind: 'action', name: 'Send → Build'},
      {
        time: 'now',
        kind: 'now',
        name: 'Send → Build',
        detail: 'Build is working',
      },
    ]);
  });

  it('says a stopped one is held', () => {
    const follow = followOf(
      item({held: {nodeId: 'do', agentId: 'build', text: '', at: ''}}),
      events,
      whole,
    );

    expect(stepsOf(runsOf(events), follow, whole, TYPES).at(-1)).toEqual({
      time: 'now',
      kind: 'now',
      name: 'Send → Build',
      detail: 'held after 5 rounds',
    });
  });

  it('shows only the latest 14 steps', () => {
    const many = Array.from({length: 6}, (_, at) =>
      ran('item_moved', ['moved', 'into', 'do'], `15:0${at}`),
    );
    const follow = followOf(item(), many, whole);

    const steps = stepsOf(runsOf(many), follow, whole, TYPES);
    expect(steps).toHaveLength(14);
    expect(steps.at(-1)).toEqual({
      time: 'now',
      kind: 'now',
      name: 'Send → Build',
    });
  });
});

describe('roundsOf', () => {
  it('lists the latest times the Send sent, as rounds', () => {
    const sends = [
      sent('do', 'Do it', '14:00'),
      sent('other', 'Something else', '14:01'),
      sent('do', 'Fix what failed\nand more', '14:02'),
      sent('do', 'Fix it again', '14:03'),
    ];

    expect(roundsOf(sends, 'do', 2)).toEqual([
      {label: 'round 1', text: 'Build was sent: Fix what failed'},
      {label: 'round 2', text: 'Build was sent: Fix it again'},
    ]);
  });
});

describe('nextOf', () => {
  it('follows what its agent finishing sets off, the true way at each condition', () => {
    const follow = followOf(
      item({sessions: [session('working')]}),
      events,
      whole,
    );

    expect(nextOf(follow, whole, TYPES)).toBe(
      'Next: when Build finishes, On session finished → Column is: In progress → Move → Done.',
    );
  });

  it('says nothing is next while a loop is stopped, or the item isn’t at a Send', () => {
    const held = followOf(
      item({held: {nodeId: 'do', agentId: 'build', text: '', at: ''}}),
      events,
      whole,
    );
    const ended = followOf(
      item(),
      [...events, ran('session_finished', ['finished', 'in'], '14:20')],
      whole,
    );

    expect(nextOf(held, whole, TYPES)).toBeNull();
    expect(nextOf(ended, whole, TYPES)).toBeNull();
  });

  it('says when nothing listens for its agent finishing', () => {
    const quiet = {
      ...whole,
      nodes: whole.nodes.filter(n => n.id !== 'finished'),
    };
    const follow = followOf(
      item({sessions: [session('working')]}),
      events,
      quiet,
    );

    expect(nextOf(follow, quiet, TYPES)).toBe(
      'Nothing listens for Build finishing, so the run ends when it does.',
    );
  });
});
