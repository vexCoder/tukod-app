import {CircleX, LoaderCircle, TriangleAlert} from 'lucide-react';
import {describe, expect, it} from 'vite-plus/test';
import type {WorkflowProblem} from '@/lib/api';
import {agent, column, node, TYPES, wire, workflow} from '../testing/fixtures';
import {
  firesFrom,
  type Follow,
  type GraphNode,
  nodesFrom,
  problemsByNode,
  wiresFrom,
} from './graph';

// The default's loop: an item moved into In progress is sent to Build, and
// Build finishing moves it on.
const whole = workflow({
  columns: [
    column('todo', {name: 'To do', category: 'unstarted'}),
    column('doing', {name: 'In progress'}),
    column('done', {name: 'Done', category: 'done'}),
  ],
  agents: [
    agent('build', {name: 'Build'}),
    agent('review', {name: 'Reviewer'}),
  ],
  nodes: [
    node('start', 'start', {}, {x: 0, y: 0}),
    node('moved', 'item_moved', {}, {x: 0, y: 140}),
    node(
      'into',
      'column_is',
      {columnId: 'doing', which: 'to'},
      {x: 260, y: 140},
    ),
    node('do', 'send', {agentId: 'build', text: 'Do it'}, {x: 520, y: 140}),
    node('finished', 'session_finished', {}, {x: 0, y: 280}),
    node('stuck', 'session_stuck', {agentId: 'review'}, {x: 0, y: 420}),
    node('asked', 'question_asked', {agentId: 'build'}, {x: 0, y: 560}),
    node('to-done', 'move', {columnId: 'done'}, {x: 260, y: 280}),
    node('end', 'end', {}, {x: 0, y: 700}),
  ],
  wires: [
    wire('w1', 'moved', 'into'),
    wire('w2', 'into', 'do', 'true'),
    wire('w3', 'finished', 'to-done'),
  ],
});

const follow = (fields: Partial<Follow> = {}): Follow => ({
  number: 2,
  nodes: new Set(),
  wires: new Set(),
  here: null,
  hereText: 'W2 is here',
  stopped: null,
  rounds: 5,
  ...fields,
});

const byId = (nodes: GraphNode[], id: string) => nodes.find(n => n.id === id)!;

describe('nodesFrom', () => {
  it('draws each node where it was left, named and lined from the catalog, with its ways out', () => {
    const nodes = nodesFrom(whole, TYPES, [], null);
    const into = byId(nodes, 'into');

    expect(into.position).toEqual({x: 260, y: 140});
    expect(into.type).toBe('graph');
    expect(into.data.name).toBe('Column is');
    expect(into.data.label).toBe('Column is: moved to In progress');
    expect(into.ariaLabel).toBe('Column is: moved to In progress');
    expect(into.data.ways).toEqual(['true', 'false']);
    expect(into.data.kind).toBe('condition');
    expect(byId(nodes, 'do').data.ways).toEqual(['out']);
    expect(byId(nodes, 'end').data.ways).toEqual(['out']);
  });

  it('locks Start and End, which can’t be removed, and nothing else', () => {
    const nodes = nodesFrom(whole, TYPES, [], null);

    expect(nodes.filter(n => n.data.locked).map(n => n.id)).toEqual([
      'start',
      'end',
    ]);
    expect(nodes.filter(n => n.deletable === false).map(n => n.id)).toEqual([
      'start',
      'end',
    ]);
  });

  it('marks a node at fault, an error red and a warning orange, each tagged with what is wrong', () => {
    const problems: WorkflowProblem[] = [
      {
        level: 'warning',
        message: "Send isn't wired to anything before it, so it never runs.",
        fix: 'Wire it.',
        nodeId: 'do',
      },
      {
        level: 'error',
        message: 'Send has no agent.',
        fix: 'Pick one.',
        nodeId: 'do',
      },
      {
        level: 'warning',
        message: 'Move warns.',
        fix: 'Fix.',
        nodeId: 'to-done',
      },
    ];
    const nodes = nodesFrom(whole, TYPES, problems, null);

    expect(byId(nodes, 'do').data.mark).toBe('problem');
    expect(byId(nodes, 'do').data.tag).toEqual({
      icon: CircleX,
      text: 'Send has no agent.',
      tone: 'failed',
    });
    expect(byId(nodes, 'to-done').data.mark).toBe('warning');
    expect(byId(nodes, 'to-done').data.tag?.tone).toBe('needs-you');
    expect(byId(nodes, 'into').data.mark).toBeUndefined();
  });

  it('draws a Clear session with one way out, and tags it to pick an agent when it has none', () => {
    const clearing = {
      ...whole,
      nodes: [...whole.nodes, node('clear', 'clear_session', {}, {x: 260})],
    };
    const nodes = nodesFrom(
      clearing,
      TYPES,
      [
        {
          level: 'error',
          message: 'Clear session has no agent.',
          fix: 'Pick one of the named agents.',
          nodeId: 'clear',
        },
      ],
      null,
    );
    const clear = byId(nodes, 'clear');

    expect(clear.ariaLabel).toBe('Clear session: no agent picked');
    expect(clear.data.ways).toEqual(['out']);
    expect(clear.data.mark).toBe('problem');
    expect(clear.data.tag).toEqual({
      icon: CircleX,
      text: 'Pick an agent',
      tone: 'failed',
    });
  });

  it('lights a followed item’s path, tags where it is, and fades the rest', () => {
    const nodes = nodesFrom(
      whole,
      TYPES,
      [],
      follow({
        nodes: new Set(['moved', 'into']),
        here: 'do',
        hereText: 'W2 is here · Build is working',
      }),
    );

    expect(byId(nodes, 'moved').data.mark).toBe('path');
    expect(byId(nodes, 'do').data.mark).toBe('here');
    expect(byId(nodes, 'do').data.tag).toEqual({
      icon: LoaderCircle,
      text: 'W2 is here · Build is working',
      tone: 'working',
      spin: true,
    });
    expect(nodes.filter(n => n.data.faded).map(n => n.id)).toEqual([
      'start',
      'finished',
      'stuck',
      'asked',
      'to-done',
      'end',
    ]);
  });

  it('marks the Send a loop was stopped at, over where the item is', () => {
    const nodes = nodesFrom(
      whole,
      TYPES,
      [],
      follow({here: 'do', stopped: 'do', rounds: 5}),
    );

    expect(byId(nodes, 'do').data.mark).toBe('stopped');
    expect(byId(nodes, 'do').data.tag).toEqual({
      icon: TriangleAlert,
      text: 'Stopped after 5 rounds',
      tone: 'needs-you',
    });
    expect(byId(nodes, 'do').data.faded).toBe(false);
  });

  it('keeps what the canvas measured, and where a node being dragged is now', () => {
    const before = nodesFrom(whole, TYPES, [], null).map(n =>
      n.id === 'do'
        ? {
            ...n,
            position: {x: 999, y: 9},
            dragging: true,
            measured: {width: 180, height: 70},
          }
        : n,
    );
    const nodes = nodesFrom(whole, TYPES, [], null, before);

    expect(byId(nodes, 'do').position).toEqual({x: 999, y: 9});
    expect(byId(nodes, 'do').measured).toEqual({width: 180, height: 70});
    expect(byId(nodes, 'into').position).toEqual({x: 260, y: 140});
  });
});

describe('problemsByNode', () => {
  it('keeps each node’s worst problem, and none for the workflow as a whole', () => {
    const problems: WorkflowProblem[] = [
      {level: 'error', message: 'No done column.', fix: 'Mark one.'},
      {level: 'warning', message: 'a', fix: '', nodeId: 'n'},
      {level: 'error', message: 'b', fix: '', nodeId: 'n'},
      {level: 'error', message: 'c', fix: '', nodeId: 'n'},
    ];

    expect(
      [...problemsByNode(problems)].map(([id, p]) => [id, p.message]),
    ).toEqual([['n', 'b']]);
  });
});

describe('wiresFrom', () => {
  it('runs each wire from its way out into its node’s way in, lit on a followed path', () => {
    expect(wiresFrom(whole, follow({wires: new Set(['w2'])}))).toEqual([
      {
        id: 'w1',
        type: 'wire',
        source: 'moved',
        sourceHandle: 'out',
        target: 'into',
        targetHandle: 'in',
        ariaLabel: 'Wire',
        data: {lit: false},
      },
      {
        id: 'w2',
        type: 'wire',
        source: 'into',
        sourceHandle: 'true',
        target: 'do',
        targetHandle: 'in',
        ariaLabel: 'Wire',
        data: {lit: true},
      },
      {
        id: 'w3',
        type: 'wire',
        source: 'finished',
        sourceHandle: 'out',
        target: 'to-done',
        targetHandle: 'in',
        ariaLabel: 'Wire',
        data: {lit: false},
      },
    ]);
  });
});

describe('firesFrom', () => {
  const ends = (lines: ReturnType<typeof firesFrom>) =>
    lines.map(l => [l.source, l.target, l.data?.tone, l.data?.label]);

  it('runs a line from each Send to the events its agent’s turns fire, for any agent or that one', () => {
    expect(ends(firesFrom(whole, null))).toEqual([
      ['do', 'finished', 'quiet', undefined],
      ['do', 'asked', 'quiet', undefined],
    ]);
    const line = firesFrom(whole, null)[0]!;
    expect([
      line.sourceHandle,
      line.targetHandle,
      line.selectable,
      line.deletable,
    ]).toEqual(['out', 'drop', false, false]);
  });

  it('draws none from a Send with no agent', () => {
    const none = {
      ...whole,
      nodes: whole.nodes.map(n => (n.id === 'do' ? node('do', 'send') : n)),
    };

    expect(firesFrom(none, null)).toEqual([]);
  });

  it('lights the lines on a followed path, and labels the one of a loop at its limit', () => {
    expect(
      ends(firesFrom(whole, follow({nodes: new Set(['do', 'finished'])}))),
    ).toEqual([
      ['do', 'finished', 'lit', undefined],
      ['do', 'asked', 'quiet', undefined],
    ]);
    expect(ends(firesFrom(whole, follow({stopped: 'do', rounds: 5})))).toEqual([
      [
        'do',
        'finished',
        'limit',
        'fires again · stops and asks after 5 rounds',
      ],
      ['do', 'asked', 'limit', 'fires again · stops and asks after 5 rounds'],
    ]);
  });

  it('runs a line from a Move on a followed path to the On item moved it set off', () => {
    const lines = firesFrom(
      whole,
      follow({nodes: new Set(['finished', 'to-done', 'moved'])}),
    );

    expect(ends(lines).at(-1)).toEqual([
      'to-done',
      'moved',
      'lit',
      'fires: moved to Done',
    ]);
  });
});
