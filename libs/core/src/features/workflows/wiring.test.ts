import type {WireRecord, WorkflowNodeRecord} from '@tukod/infra-db';
import {describe, expect, it} from 'vite-plus/test';
import {EVENT_TYPES, NODE_TYPES, type NodeType} from './node-types';
import {eventsBefore, misfitOf, refusalOf, wiringOf} from './wiring';

const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};

const node = (
  id: string,
  type: NodeType,
  config: Record<string, unknown> = {},
): WorkflowNodeRecord => ({
  id,
  workflowId: 'wf',
  kind: NODE_TYPES[type].kind,
  type,
  config: {...NODE_TYPES[type].defaults, ...config},
  x: 0,
  y: 0,
  ...stamped,
});

/** Wires given as `from>to`. */
const wires = (...pairs: string[]): WireRecord[] =>
  pairs.map(pair => {
    const [fromNodeId = '', toNodeId = ''] = pair.split('>');
    return {
      id: pair,
      workflowId: 'wf',
      fromNodeId,
      fromPort: 'out',
      toNodeId,
      ...stamped,
    };
  });

const MOVES = ['before_task_moved', 'task_moved'];
const AGENTS = ['session_finished', 'session_stuck', 'question_asked'];
const EVERY = [...EVENT_TYPES];
const AFTER = EVERY.filter(type => type !== 'before_task_moved');

describe('misfitOf', () => {
  it.each<{
    what: string;
    type: NodeType;
    config?: Record<string, unknown>;
    after: readonly string[];
  }>([
    {what: 'Moved by?', type: 'moved_by', after: MOVES},
    {
      what: 'Which column? on moved to',
      type: 'column_is',
      config: {which: 'to'},
      after: MOVES,
    },
    {
      what: 'Which column? on moved from',
      type: 'column_is',
      config: {which: 'from'},
      after: MOVES,
    },
    {
      what: 'Which column? on is in',
      type: 'column_is',
      config: {which: 'in'},
      after: EVERY,
    },
    {what: 'From agent?', type: 'agent_is', after: AGENTS},
    {what: 'Which status?', type: 'task_is', after: EVERY},
    {what: 'Work items done?', type: 'work_items_done', after: EVERY},
    {what: 'Test cases passed?', type: 'test_cases_pass', after: EVERY},
    {what: 'Has label?', type: 'has_label', after: EVERY},
    {what: 'Touches files?', type: 'touches_files', after: EVERY},
    {what: 'Column has room?', type: 'column_has_room', after: EVERY},
    {what: 'Block', type: 'refuse', after: ['before_task_moved']},
    {what: 'Send', type: 'send', after: AFTER},
    {what: 'Move', type: 'move', after: AFTER},
    {what: 'Reset', type: 'clear_session', after: AFTER},
  ])('lets $what follow only its own events', ({type, config, after}) => {
    expect(
      EVERY.filter(event => misfitOf(node('n', type, config), event) === null),
    ).toEqual(EVERY.filter(event => after.includes(event)));
  });

  it('says what the node needs, and how to fix it', () => {
    expect(misfitOf(node('n', 'moved_by'), 'session_finished')).toEqual({
      message: 'Moved by? needs a task move.',
      fix: 'Wire it after On task moved or On before move.',
    });
    expect(
      misfitOf(node('n', 'column_is', {which: 'to'}), 'task_created'),
    ).toEqual({
      message: 'Which column? needs a task move.',
      fix: 'Wire it after On task moved or On before move, or set it to Is in.',
    });
    expect(misfitOf(node('n', 'agent_is'), 'task_moved')).toEqual({
      message: 'From agent? needs an agent event.',
      fix: 'Wire it after On agent finished, On agent failed or On agent question.',
    });
    expect(misfitOf(node('n', 'refuse'), 'task_moved')).toEqual({
      message: 'Block only works after On before move.',
      fix: 'Wire it after On before move.',
    });
    expect(misfitOf(node('n', 'send'), 'before_task_moved')).toEqual({
      message:
        'Send comes after On before move, which can only check and block.',
      fix: 'Move it after On task moved instead.',
    });
  });
});

describe('eventsBefore', () => {
  it('finds each event whose chain reaches the node, through every node between and round a loop', () => {
    const graph = {
      nodes: [
        node('moved', 'task_moved'),
        node('finished', 'session_finished'),
        node('stuck', 'session_stuck'),
        node('a', 'has_label'),
        node('b', 'send'),
        node('loose', 'has_label'),
      ],
      wires: wires('moved>a', 'a>b', 'b>a', 'finished>b'),
    };

    expect(eventsBefore(graph, 'b').map(n => n.id)).toEqual([
      'moved',
      'finished',
    ]);
    expect(eventsBefore(graph, 'stuck').map(n => n.id)).toEqual(['stuck']);
    expect(eventsBefore(graph, 'loose')).toEqual([]);
  });
});

describe('refusalOf', () => {
  const nodes = [
    node('moved', 'task_moved'),
    node('before', 'before_task_moved'),
    node('finished', 'session_finished'),
    node('label', 'has_label'),
    node('by', 'moved_by'),
    node('who', 'agent_is'),
    node('block', 'refuse'),
    node('send', 'send'),
  ];
  /** Why a wire `from>to` is refused, with these already there. */
  const refusal = (pair: string, ...there: string[]) => {
    const [fromNodeId = '', toNodeId = ''] = pair.split('>');
    return refusalOf({nodes, wires: wires(...there)}, {fromNodeId, toNodeId});
  };

  it('lets a wire be that can work', () => {
    expect(refusal('moved>by')).toBeNull();
    expect(refusal('finished>who')).toBeNull();
    expect(refusal('before>block')).toBeNull();
    expect(refusal('label>send', 'moved>label')).toBeNull();
  });

  it('refuses one into an event, or from a node to itself', () => {
    expect(refusal('label>moved')).toBe(
      'Nothing is wired into an event: it starts a chain.',
    );
    expect(refusal('label>label')).toBe("A node can't be wired to itself.");
  });

  it('refuses one to a node the event that starts the chain can’t have, through the checks between', () => {
    expect(refusal('finished>by')).toBe('Moved by? needs a task move.');
    expect(refusal('label>by', 'finished>label')).toBe(
      'Moved by? needs a task move.',
    );
    expect(refusal('label>who', 'moved>label')).toBe(
      'From agent? needs an agent event.',
    );
    expect(refusal('label>send', 'before>label')).toBe(
      'Send comes after On before move, which can only check and block.',
    );
  });

  it('refuses one when any of the events before it can’t have the node', () => {
    expect(refusal('label>by', 'moved>label', 'finished>label')).toBe(
      'Moved by? needs a task move.',
    );
  });

  it('refuses an event at the front of a chain with a wrong node further on, naming it', () => {
    expect(refusal('finished>label', 'label>send', 'send>by')).toBe(
      'Moved by? needs a task move.',
    );
  });

  it('lets a chain no event starts yet be wired freely', () => {
    expect(refusal('label>by')).toBeNull();
    expect(refusal('by>who', 'label>by')).toBeNull();
    expect(refusal('who>block', 'label>by', 'by>who')).toBeNull();
  });
});

describe('wiringOf', () => {
  it('lists each two nodes that can’t be wired, and each Which column? whose event isn’t a move', () => {
    const graph = {
      nodes: [
        node('moved', 'task_moved'),
        node('finished', 'session_finished'),
        node('to', 'column_is', {which: 'to'}),
        node('in', 'column_is', {which: 'in'}),
        node('loose', 'column_is', {which: 'in'}),
      ],
      wires: wires('moved>to', 'finished>in'),
    };

    const {refused, onlyIsIn} = wiringOf(graph);

    const event = 'Nothing is wired into an event: it starts a chain.';
    const move = 'Which column? needs a task move.';
    expect(
      refused.map(r => [`${r.fromNodeId}>${r.toNodeId}`, r.message]),
    ).toEqual([
      ['moved>finished', event],
      ['finished>moved', event],
      ['finished>to', move],
      ['to>moved', event],
      ['to>finished', event],
      ['in>moved', event],
      ['in>finished', event],
      ['in>to', move],
      ['loose>moved', event],
      ['loose>finished', event],
    ]);
    expect(onlyIsIn).toEqual(['in']);
  });
});
