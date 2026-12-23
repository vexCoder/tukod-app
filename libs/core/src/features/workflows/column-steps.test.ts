import type {
  ColumnCategory,
  ColumnRecord,
  NodeKind,
  NodePort,
  WireRecord,
  WorkflowAgentRecord,
  WorkflowNodeRecord,
} from '@tukod/infra-db';
import {describe, expect, it} from 'vite-plus/test';
import {after, columnSteps, workColumn} from './column-steps';
import type {Workflow} from './workflow.service';

const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};
const made = {workflowId: 'wf', ...stamped};

const column = (id: string, category: ColumnCategory): ColumnRecord => ({
  id,
  name: id,
  position: 1,
  category,
  color: 'gray',
  ...made,
});

const agent = (id: string, name: string): WorkflowAgentRecord => ({
  id,
  name,
  position: 1,
  agent: 'claude-code',
  mode: 'auto',
  model: null,
  effort: null,
  instructions: '',
  autoCompact: null,
  ...made,
});

const node = (
  id: string,
  kind: NodeKind,
  type: string,
  config: Record<string, unknown> = {},
): WorkflowNodeRecord => ({id, kind, type, config, x: 0, y: 0, ...made});

const wire = (
  fromNodeId: string,
  fromPort: NodePort,
  toNodeId: string,
): WireRecord => ({
  id: `${fromNodeId}-${fromPort}-${toNodeId}`,
  fromNodeId,
  fromPort,
  toNodeId,
  ...made,
});

const moved = node('moved', 'event', 'task_moved');
const moving = node('moving', 'event', 'before_task_moved');
const isIn = (which: string, columnIds: unknown) =>
  node('is', 'condition', 'column_is', {which, columnIds});
const send = (id: string, text: unknown, agentId: unknown = 'a1') =>
  node(id, 'action', 'send', {agentId, text});
const allDone = node('all-done', 'condition', 'work_items_done');
const block = node('block', 'action', 'refuse', {reason: 'Not yet.'});

/** To do, Doing, Checking and Done, with agents Build and Reviewer, and this graph. */
const board = (nodes: WorkflowNodeRecord[], wires: WireRecord[]): Workflow => ({
  workflow: {id: 'wf', name: 'wf', ...stamped},
  columns: [
    column('todo', 'unstarted'),
    column('doing', 'started'),
    column('checking', 'started'),
    column('done', 'done'),
  ],
  agents: [agent('a1', 'Build'), agent('a2', 'Reviewer')],
  nodes,
  wires,
});

/** What each column that has any agent told something says, by column. */
const sendsOf = (workflow: Workflow) =>
  Object.fromEntries(
    columnSteps(workflow)
      .filter(({sends}) => sends.length > 0)
      .map(({column: {id}, sends}) => [
        id,
        sends.map(s => `${s.agent}: ${s.text}`),
      ]),
  );

/** The columns that need every work item done first. */
const guarded = (workflow: Workflow) =>
  columnSteps(workflow)
    .filter(({needsAllDone}) => needsAllDone)
    .map(({column: {id}}) => id);

describe('what coming into each column sets off', () => {
  it('is nothing for every column, in the order of the board, when the workflow does nothing', () => {
    const empty = board([], []);

    expect(columnSteps(empty)).toEqual(
      empty.columns.map(c => ({column: c, sends: [], needsAllDone: false})),
    );
  });

  it.each(['to', 'in'])(
    'is what comes after each column ticked in a "%s" switch, and after other for the rest',
    which => {
      const workflow = board(
        [
          moved,
          isIn(which, ['doing', 'checking']),
          send('yes', 'Work.'),
          send('no', 'Rest.', 'a2'),
        ],
        [
          wire('moved', 'out', 'is'),
          wire('is', 'doing', 'yes'),
          wire('is', 'checking', 'yes'),
          wire('is', 'other', 'no'),
        ],
      );

      expect(sendsOf(workflow)).toEqual({
        todo: ['Reviewer: Rest.'],
        doing: ['Build: Work.'],
        checking: ['Build: Work.'],
        done: ['Reviewer: Rest.'],
      });
    },
  );

  it('is what each column ticked in a switch leads to, for that one only', () => {
    const workflow = board(
      [
        moved,
        isIn('to', ['doing', 'checking']),
        send('work', 'Work.'),
        send('look', 'Look.', 'a2'),
      ],
      [
        wire('moved', 'out', 'is'),
        wire('is', 'doing', 'work'),
        wire('is', 'checking', 'look'),
      ],
    );

    expect(sendsOf(workflow)).toEqual({
      doing: ['Build: Work.'],
      checking: ['Reviewer: Look.'],
    });
  });

  it('is what comes after every way of a switch on the column it comes from, which could be any', () => {
    const workflow = board(
      [
        moved,
        isIn('from', ['doing']),
        send('yes', 'Work.'),
        send('no', 'Rest.', 'a2'),
      ],
      [
        wire('moved', 'out', 'is'),
        wire('is', 'doing', 'yes'),
        wire('is', 'other', 'no'),
      ],
    );
    const both = ['Build: Work.', 'Reviewer: Rest.'];

    expect(sendsOf(workflow)).toEqual({
      todo: both,
      doing: both,
      checking: both,
      done: both,
    });
  });

  it('is what comes after other when a switch on the column has none ticked', () => {
    const workflow = board(
      [moved, isIn('to', undefined), send('yes', 'Work.'), send('no', 'Rest.')],
      [
        wire('moved', 'out', 'is'),
        wire('is', 'doing', 'yes'),
        wire('is', 'other', 'no'),
      ],
    );
    const rest = ['Build: Rest.'];

    expect(sendsOf(workflow)).toEqual({
      todo: rest,
      doing: rest,
      checking: rest,
      done: rest,
    });
  });

  it('is what comes after both ways of a check about anything else', () => {
    const workflow = board(
      [
        moved,
        isIn('to', ['doing']),
        node('who', 'condition', 'moved_by', {by: 'person'}),
        send('yes', 'Work.'),
        send('no', 'Rest.', 'a2'),
      ],
      [
        wire('moved', 'out', 'is'),
        wire('is', 'doing', 'who'),
        wire('who', 'yes', 'yes'),
        wire('who', 'no', 'no'),
      ],
    );

    expect(sendsOf(workflow)).toEqual({
      doing: ['Build: Work.', 'Reviewer: Rest.'],
    });
  });

  it('is every Send in order, through other actions and from every Task moved, its message trimmed', () => {
    const workflow = board(
      [
        moved,
        send('first', ' Work. '),
        node('fresh', 'action', 'clear_session', {agentId: 'a2'}),
        send('second', 'Look.', 'a2'),
        node('moved-too', 'event', 'task_moved'),
        isIn('to', ['done']),
        send('third', 'Hand over.'),
      ],
      [
        wire('moved', 'out', 'first'),
        wire('first', 'out', 'fresh'),
        wire('fresh', 'out', 'second'),
        wire('moved-too', 'out', 'is'),
        wire('is', 'done', 'third'),
      ],
    );

    const {todo, done} = sendsOf(workflow);
    expect(todo).toEqual(['Build: Work.', 'Reviewer: Look.']);
    expect(done).toHaveLength(3);
    expect(done).toEqual(
      expect.arrayContaining([
        'Build: Work.',
        'Reviewer: Look.',
        'Build: Hand over.',
      ]),
    );
  });

  it('tells of a Send once when it is reached twice, or by a loop', () => {
    const workflow = board(
      [
        moved,
        isIn('to', ['doing']),
        node('who', 'condition', 'moved_by', {by: 'person'}),
        send('work', 'Work.'),
      ],
      [
        wire('moved', 'out', 'is'),
        wire('is', 'doing', 'who'),
        wire('who', 'yes', 'work'),
        wire('who', 'no', 'work'),
        wire('work', 'out', 'is'),
      ],
    );

    expect(sendsOf(workflow)).toEqual({doing: ['Build: Work.']});
  });

  it('leaves out a Send with no agent, or one that is gone, or no message', () => {
    const sends = [
      send('no-agent', 'Work.', null),
      send('agent-gone', 'Work.', 'gone'),
      send('blank', '  '),
      send('no-text', undefined),
      send('good', 'Work.'),
    ];
    const workflow = board(
      [moved, isIn('to', ['doing']), ...sends],
      [
        wire('moved', 'out', 'is'),
        ...sends.map(({id}) => wire('is', 'doing', id)),
      ],
    );

    expect(sendsOf(workflow)).toEqual({doing: ['Build: Work.']});
  });

  it('is not what other events set off, nor a Send nothing leads to', () => {
    const workflow = board(
      [
        moved,
        node('made', 'event', 'task_created'),
        node('finished', 'event', 'session_finished', {agentId: null}),
        moving,
        send('a', 'Made.'),
        send('b', 'Finished.'),
        send('c', 'Moving.'),
        send('d', 'Loose.'),
      ],
      [
        wire('made', 'out', 'a'),
        wire('finished', 'out', 'b'),
        wire('moving', 'out', 'c'),
      ],
    );

    expect(sendsOf(workflow)).toEqual({});
  });
});

describe('needing every work item done', () => {
  it('is for every column when leaving the one it is in is blocked: it has not moved yet', () => {
    const workflow = board(
      [moving, isIn('in', ['doing']), allDone, block],
      [
        wire('moving', 'out', 'is'),
        wire('is', 'doing', 'all-done'),
        wire('all-done', 'no', 'block'),
      ],
    );

    expect(guarded(workflow)).toEqual(['todo', 'doing', 'checking', 'done']);
  });

  it('is for the columns whose way in is blocked while a work item is left', () => {
    const workflow = board(
      [moving, isIn('to', ['checking', 'done']), allDone, block],
      [
        wire('moving', 'out', 'is'),
        wire('is', 'checking', 'all-done'),
        wire('is', 'done', 'all-done'),
        wire('all-done', 'no', 'block'),
      ],
    );

    expect(guarded(workflow)).toEqual(['checking', 'done']);
  });

  it.each([
    [
      'the move is blocked once all are done instead',
      [
        wire('moving', 'out', 'all-done'),
        wire('all-done', 'yes', 'block'),
        wire('all-done', 'no', 'who'),
      ],
    ],
    [
      'nothing comes after a work item left',
      [wire('moving', 'out', 'all-done')],
    ],
    [
      'another check blocks the move',
      [wire('moving', 'out', 'who'), wire('who', 'no', 'block')],
    ],
    [
      'it is only checked once the task has moved',
      [wire('moved', 'out', 'all-done'), wire('all-done', 'no', 'block')],
    ],
  ])('is for no column when %s', (_, wires) => {
    const who = node('who', 'condition', 'moved_by', {by: 'person'});

    expect(guarded(board([moving, moved, who, allDone, block], wires))).toEqual(
      [],
    );
  });
});

describe('the column where work is done', () => {
  /** Has Build told something as a task comes into these columns. */
  const telling = (...ids: string[]) =>
    board(
      [moved, isIn('to', ids), send('work', 'Work.')],
      [wire('moved', 'out', 'is'), ...ids.map(id => wire('is', id, 'work'))],
    );

  it('is the first one where an agent is told something', () => {
    expect(workColumn(telling('checking', 'doing'))?.id).toBe('doing');
    expect(workColumn(telling('checking'))?.id).toBe('checking');
  });

  it('is never To do or Done', () => {
    expect(workColumn(telling('todo', 'checking', 'done'))?.id).toBe(
      'checking',
    );
    expect(workColumn(telling('todo', 'done'))).toBeNull();
  });

  it('is none when no agent is told anything', () => {
    expect(workColumn(board([moved], []))).toBeNull();
  });
});

describe("what comes after a node's way out", () => {
  it('is every node wired to that way out and no other, but none that is gone', () => {
    const check = isIn('to', ['doing']);
    const [one, two, other] = [
      send('one', 'One.'),
      send('two', 'Two.'),
      send('other', 'Other.'),
    ] as const;
    const workflow = board(
      [moved, check, one, two, other],
      [
        wire('moved', 'out', 'is'),
        wire('is', 'doing', 'one'),
        wire('is', 'doing', 'gone'),
        wire('is', 'doing', 'two'),
        wire('is', 'other', 'other'),
      ],
    );

    expect(after(workflow, check, 'doing')).toEqual([one, two]);
    expect(after(workflow, check, 'other')).toEqual([other]);
    expect(after(workflow, check, 'out')).toEqual([]);
  });
});
