import {CircleX} from 'lucide-react';
import {describe, expect, it} from 'vite-plus/test';
import type {WorkflowProblem} from '@/lib/api';
import {agent, column, node, TYPES, wire, workflow} from '../testing/fixtures';
import {
  firesFrom,
  type GraphNode,
  nodesFrom,
  problemsByNode,
  wiresFrom,
  withPull,
} from './graph';

// Build is told of a task moved into In progress, and its finishing moves it
// on.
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
    node('moved', 'task_moved', {}, {x: 0, y: 140}),
    node(
      'into',
      'column_is',
      {columnIds: ['doing'], which: 'to'},
      {x: 260, y: 140},
    ),
    node('do', 'send', {agentId: 'build', text: 'Do it'}, {x: 520, y: 140}),
    node('finished', 'session_finished', {}, {x: 0, y: 280}),
    node('stuck', 'session_stuck', {agentId: 'review'}, {x: 0, y: 420}),
    node('asked', 'question_asked', {agentId: 'build'}, {x: 0, y: 560}),
    node('to-done', 'move', {columnId: 'done'}, {x: 260, y: 280}),
    node('no', 'refuse', {reason: 'Full'}, {x: 520, y: 280}),
  ],
  wires: [
    wire('w1', 'moved', 'into'),
    wire('w2', 'into', 'do', 'doing'),
    wire('w3', 'finished', 'to-done'),
  ],
});

const byId = (nodes: GraphNode[], id: string) => nodes.find(n => n.id === id)!;

describe('nodesFrom', () => {
  it('draws each node where it was left, named and lined from the catalog, with its ways out', () => {
    const nodes = nodesFrom(whole, TYPES, []);
    const into = byId(nodes, 'into');

    expect(into.position).toEqual({x: 260, y: 140});
    expect(into.type).toBe('graph');
    expect(into.data.name).toBe('Which column?');
    expect(into.data.label).toBe(
      'Which column? the one it moved to: In progress',
    );
    expect(into.ariaLabel).toBe(
      'Which column? the one it moved to: In progress',
    );
    expect(into.data.ways).toEqual([
      {id: 'doing', label: 'In progress', color: 'gray'},
      {
        id: 'other',
        label: 'Else',
        rest: true,
        hint: 'Any other column: To do, Done',
      },
    ]);
    expect(into.data.kind).toBe('condition');
    expect(byId(nodes, 'do').data.ways).toEqual([{id: 'out'}]);
    expect(byId(nodes, 'no').data.ways).toEqual([]);
  });

  it('lets any node be removed', () => {
    expect(
      nodesFrom(whole, TYPES, []).filter(n => n.deletable === false),
    ).toEqual([]);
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
    const nodes = nodesFrom(whole, TYPES, problems);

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

  it('draws a Reset with one way out, and tags it to pick an agent when it has none', () => {
    const clearing = {
      ...whole,
      nodes: [...whole.nodes, node('clear', 'clear_session', {}, {x: 260})],
    };
    const nodes = nodesFrom(clearing, TYPES, [
      {
        level: 'error',
        message: 'Reset has no agent.',
        fix: 'Pick one of the agents.',
        nodeId: 'clear',
      },
    ]);
    const clear = byId(nodes, 'clear');

    expect(clear.ariaLabel).toBe('Reset: no agent picked');
    expect(clear.data.ways).toEqual([{id: 'out'}]);
    expect(clear.data.mark).toBe('problem');
    expect(clear.data.tag).toEqual({
      icon: CircleX,
      text: 'Pick an agent',
      tone: 'failed',
    });
  });

  it('keeps what the canvas measured, and where a node being dragged is now', () => {
    const before = nodesFrom(whole, TYPES, []).map(n =>
      n.id === 'do'
        ? {
            ...n,
            position: {x: 999, y: 9},
            dragging: true,
            measured: {width: 180, height: 70},
          }
        : n,
    );
    const nodes = nodesFrom(whole, TYPES, [], before);

    expect(byId(nodes, 'do').position).toEqual({x: 999, y: 9});
    expect(byId(nodes, 'do').measured).toEqual({width: 180, height: 70});
    expect(byId(nodes, 'into').position).toEqual({x: 260, y: 140});
  });
});

describe('withPull', () => {
  const refused = [
    {fromNodeId: 'finished', toNodeId: 'into', message: 'It needs a move.'},
    {fromNodeId: 'finished', toNodeId: 'no', message: 'Only after a move.'},
    {fromNodeId: 'moved', toNodeId: 'do', message: 'Not from here.'},
  ];
  const nodes = nodesFrom(whole, TYPES, []);

  it('fades each node the wire can’t go to, and reddens the one it is over, saying why', () => {
    const pulled = withPull(nodes, refused, {from: 'finished', over: 'no'});

    expect(pulled.filter(n => n.data.faded).map(n => n.id)).toEqual(['into']);
    expect(byId(pulled, 'no').data.mark).toBe('problem');
    expect(byId(pulled, 'no').data.tag).toEqual({
      icon: CircleX,
      text: 'Only after a move.',
      tone: 'failed',
    });
    expect(byId(pulled, 'do')).toBe(byId(nodes, 'do'));
  });

  it('leaves a node it can go to as it is, pointed at or not, and every one when none is pulled', () => {
    expect(
      withPull(nodes, refused, {from: 'moved', over: 'into'})
        .filter(n => n.data.mark || n.data.faded)
        .map(n => n.id),
    ).toEqual(['do']);
    expect(withPull(nodes, refused, null)).toEqual(nodes);
  });
});

describe('problemsByNode', () => {
  it('keeps each node’s worst problem, and none for the workflow as a whole', () => {
    const problems: WorkflowProblem[] = [
      {level: 'error', message: 'No agent is ever told.', fix: 'Wire one.'},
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
  it('runs each wire from its way out into its node’s way in', () => {
    expect(wiresFrom(whole)).toEqual([
      {
        id: 'w1',
        type: 'wire',
        source: 'moved',
        sourceHandle: 'out',
        target: 'into',
        targetHandle: 'in',
        ariaLabel: 'Wire',
        data: {},
      },
      {
        id: 'w2',
        type: 'wire',
        source: 'into',
        sourceHandle: 'doing',
        target: 'do',
        targetHandle: 'in',
        ariaLabel: 'Wire',
        data: {},
      },
      {
        id: 'w3',
        type: 'wire',
        source: 'finished',
        sourceHandle: 'out',
        target: 'to-done',
        targetHandle: 'in',
        ariaLabel: 'Wire',
        data: {},
      },
    ]);
  });

  it('marks one that can’t work, made before that was refused', () => {
    const refused = [
      {fromNodeId: 'finished', toNodeId: 'to-done', message: 'No.'},
      {fromNodeId: 'finished', toNodeId: 'into', message: 'No.'},
    ];

    expect(
      wiresFrom(whole, refused)
        .filter(w => w.data?.wrong)
        .map(w => w.id),
    ).toEqual(['w3']);
  });
});

describe('firesFrom', () => {
  const ends = (lines: ReturnType<typeof firesFrom>) =>
    lines.map(l => [l.source, l.target]);

  it('runs a line from the Send picked to the events its agent’s turns fire, for any agent or that one', () => {
    expect(ends(firesFrom(whole, 'do'))).toEqual([
      ['do', 'finished'],
      ['do', 'asked'],
    ]);
    const line = firesFrom(whole, 'do')[0]!;
    expect([
      line.sourceHandle,
      line.targetHandle,
      line.selectable,
      line.deletable,
    ]).toEqual(['out', 'drop', false, false]);
  });

  it('runs one into the event picked, from each Send that sets it off, and none for any other pick', () => {
    expect(ends(firesFrom(whole, 'finished'))).toEqual([['do', 'finished']]);
    expect(ends(firesFrom(whole, 'stuck'))).toEqual([]);
    expect(ends(firesFrom(whole, 'into'))).toEqual([]);
    expect(ends(firesFrom(whole, null))).toEqual([]);
  });

  it('runs them only to the events that listen to its agent, once another is picked', () => {
    const other = {
      ...whole,
      nodes: whole.nodes.map(n =>
        n.id === 'do' ? node('do', 'send', {agentId: 'review'}) : n,
      ),
    };

    expect(ends(firesFrom(other, 'do'))).toEqual([
      ['do', 'finished'],
      ['do', 'stuck'],
    ]);
  });

  it('runs none from a node that names an agent but tells it nothing', () => {
    const clearing = {
      ...whole,
      nodes: whole.nodes.map(n =>
        n.id === 'do' ? node('do', 'clear_session', {agentId: 'build'}) : n,
      ),
    };

    expect(firesFrom(clearing, 'do')).toEqual([]);
  });

  it('draws none from a Send with no agent', () => {
    const none = {
      ...whole,
      nodes: whole.nodes.map(n => (n.id === 'do' ? node('do', 'send') : n)),
    };

    expect(firesFrom(none, 'do')).toEqual([]);
  });
});
