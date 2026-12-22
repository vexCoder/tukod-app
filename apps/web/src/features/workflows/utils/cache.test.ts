import {describe, expect, it} from 'vite-plus/test';
import {agent, column, node, wire, workflow} from '../testing/fixtures';
import {
  renamed,
  withAgent,
  withAgentEdit,
  withColumn,
  withColumnAt,
  withColumnEdit,
  withNode,
  withNodeEdit,
  withoutAgent,
  withoutColumn,
  withoutNode,
  withoutWire,
  withWire,
} from './cache';

const whole = workflow({
  columns: [column('todo'), column('done', {category: 'done'})],
  agents: [agent('build'), agent('review')],
  nodes: [
    node('a', 'task_moved'),
    node('b', 'column_is', {columnId: 'todo'}),
    node('c', 'send'),
  ],
  wires: [wire('w1', 'a', 'b'), wire('w2', 'b', 'c', 'true')],
});

describe('the workflow', () => {
  it('takes its new name trimmed', () => {
    expect(renamed(whole, '  Review heavy ').workflow.name).toBe(
      'Review heavy',
    );
  });
});

describe('columns', () => {
  it('puts one at a place, the others closing up, each numbered by its place', () => {
    const three = workflow({
      columns: [
        column('todo', {position: 1}),
        column('doing', {position: 2}),
        column('done', {position: 3}),
      ],
    });
    const placed = (id: string, to: number) =>
      withColumnAt(three, id, to).columns.map(c => [c.id, c.position]);

    expect(placed('done', 1)).toEqual([
      ['done', 1],
      ['todo', 2],
      ['doing', 3],
    ]);
    expect(placed('todo', 2)).toEqual([
      ['doing', 1],
      ['todo', 2],
      ['done', 3],
    ]);
    expect(placed('todo', 9)).toEqual([
      ['doing', 1],
      ['done', 2],
      ['todo', 3],
    ]);
    expect(placed('done', 0)).toEqual(placed('done', 1));
    expect(withColumnAt(three, 'gone', 1)).toBe(three);
  });

  it('adds one at the right end', () => {
    expect(withColumn(whole, column('new')).columns.map(c => c.id)).toEqual([
      'todo',
      'done',
      'new',
    ]);
  });

  it('changes only what is given, the name trimmed', () => {
    const edited = withColumnEdit(whole, 'todo', {
      name: ' Backlog ',
      color: undefined,
      category: 'unstarted',
    });

    expect(edited.columns[0]).toMatchObject({
      name: 'Backlog',
      color: 'gray',
      category: 'unstarted',
    });
    expect(edited.columns[1]).toBe(whole.columns[1]);
  });

  it('changes who gets one’s comments, or that no one does', () => {
    const to = (agentId: string | null) => ({color: 'blue' as const, agentId});
    const picked = withColumnEdit(whole, 'todo', to('build'));

    expect(picked.columns[0]!.agentId).toBe('build');
    expect(
      withColumnEdit(picked, 'todo', to(null)).columns[0]!.agentId,
    ).toBeNull();
  });

  it('removes one', () => {
    expect(withoutColumn(whole, 'todo').columns.map(c => c.id)).toEqual([
      'done',
    ]);
  });
});

describe('agents', () => {
  it('adds one at the end, and changes what is given, trimmed', () => {
    expect(withAgent(whole, agent('new')).agents.map(a => a.id)).toEqual([
      'build',
      'review',
      'new',
    ]);
    expect(
      withAgentEdit(whole, 'build', {
        name: ' Builder ',
        instructions: ' Build it. ',
        mode: null,
      }).agents[0],
    ).toMatchObject({
      name: 'Builder',
      instructions: 'Build it.',
      mode: null,
      effort: null,
    });
  });

  it('removes one', () => {
    const left = withoutAgent(whole, 'build');

    expect(left.agents.map(a => a.id)).toEqual(['review']);
  });

  it('takes a removed one off the columns whose comments it got, and leaves the others’', () => {
    const read = workflow({
      columns: [
        column('todo'),
        column('doing', {agentId: 'build'}),
        column('review', {agentId: 'review'}),
        column('done', {agentId: 'build'}),
      ],
      agents: [agent('build'), agent('review')],
    });

    expect(
      withoutAgent(read, 'build').columns.map(c => [c.id, c.agentId]),
    ).toEqual([
      ['todo', null],
      ['doing', null],
      ['review', 'review'],
      ['done', null],
    ]);
  });
});

describe('nodes', () => {
  it('adds one', () => {
    expect(withNode(whole, node('d', 'move')).nodes.map(n => n.id)).toEqual([
      'a',
      'b',
      'c',
      'd',
    ]);
  });

  it('moves one, or lays settings over the ones it has', () => {
    const moved = withNodeEdit(whole, 'b', {x: 24, y: 36});
    expect(moved.nodes[1]).toMatchObject({
      x: 24,
      y: 36,
      config: {columnId: 'todo', which: 'in'},
    });

    const set = withNodeEdit(whole, 'b', {config: {which: 'to'}, x: undefined});
    expect(set.nodes[1]).toMatchObject({
      x: 0,
      y: 0,
      config: {columnId: 'todo', which: 'to'},
    });
  });

  it('removes one with the wires into it and out of it', () => {
    const left = withoutNode(whole, 'b');

    expect(left.nodes.map(n => n.id)).toEqual(['a', 'c']);
    expect(left.wires).toEqual([]);
  });
});

describe('wires', () => {
  it('adds one, once', () => {
    const added = withWire(whole, wire('w3', 'a', 'c'));

    expect(added.wires.map(w => w.id)).toEqual(['w1', 'w2', 'w3']);
    expect(withWire(added, wire('w3', 'a', 'c'))).toBe(added);
  });

  it('removes one', () => {
    expect(withoutWire(whole, 'w1').wires.map(w => w.id)).toEqual(['w2']);
  });
});
