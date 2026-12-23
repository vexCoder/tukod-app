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
    node('b', 'column_is', {columnIds: ['todo']}),
    node('c', 'send'),
  ],
  wires: [wire('w1', 'a', 'b'), wire('w2', 'b', 'c', 'todo')],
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

  it.each(['unstarted', 'done'] as const)(
    'hands %s to the column that takes it, starting the one that had it and no other',
    category => {
      const {columns} = workflow({
        columns: [
          column('todo', {category: 'unstarted'}),
          column('doing'),
          column('done', {category: 'done'}),
        ],
      });
      const before = workflow({columns});
      const had = columns.find(c => c.category === category)!.id;
      const categories = (after: typeof before) =>
        Object.fromEntries(after.columns.map(c => [c.id, c.category]));
      const now = {
        todo: 'unstarted',
        doing: 'started',
        done: 'done',
        [had]: 'started',
      };

      expect(categories(withColumnEdit(before, 'doing', {category}))).toEqual({
        ...now,
        doing: category,
      });
      expect(categories(withColumn(before, column('new', {category})))).toEqual(
        {...now, new: category},
      );
    },
  );

  it('leaves the one for new tasks and the done one when a started one is edited or added', () => {
    const before = workflow({
      columns: [
        column('todo', {category: 'unstarted'}),
        column('done', {category: 'done'}),
        column('doing'),
      ],
    });
    const categories = (after: typeof before) =>
      after.columns.map(c => c.category);

    expect(
      categories(withColumnEdit(before, 'doing', {category: 'started'})),
    ).toEqual(['unstarted', 'done', 'started']);
    expect(categories(withColumnEdit(before, 'todo', {name: 'Next'}))).toEqual([
      'unstarted',
      'done',
      'started',
    ]);
    expect(categories(withColumn(before, column('new')))).toEqual([
      'unstarted',
      'done',
      'started',
      'started',
    ]);
  });

  it('removes one, with the wires out of a switch by it', () => {
    const left = withoutColumn(whole, 'todo');

    expect(left.columns.map(c => c.id)).toEqual(['done']);
    expect(left.wires.map(w => w.id)).toEqual(['w1']);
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
      config: {columnIds: ['todo'], which: 'in'},
    });

    const set = withNodeEdit(whole, 'b', {config: {which: 'to'}, x: undefined});
    expect(set.nodes[1]).toMatchObject({
      x: 0,
      y: 0,
      config: {columnIds: ['todo'], which: 'to'},
    });
  });

  it('takes the wires out of a switch along once their choice is unticked, not when it only moves', () => {
    const wires = (edit: Parameters<typeof withNodeEdit>[2]) =>
      withNodeEdit(whole, 'b', edit).wires.map(w => w.id);

    expect(wires({config: {columnIds: ['done']}})).toEqual(['w1']);
    expect(wires({config: {columnIds: ['todo', 'done']}})).toEqual([
      'w1',
      'w2',
    ]);
    expect(wires({x: 24})).toEqual(['w1', 'w2']);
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
