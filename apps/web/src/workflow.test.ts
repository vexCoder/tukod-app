import {MarkerType} from '@xyflow/react';
import {describe, expect, it} from 'vite-plus/test';
import type {Column, Transition} from './api';
import {
  ACTION_TYPES,
  actionOf,
  actionText,
  actionTypesFor,
  COLUMN_COLORS,
  COLUMN_SESSIONS,
  canConnect,
  edgesFrom,
  nextSpot,
  fieldsOf,
  hexOf,
  nodesFrom,
} from './workflow';

const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};

const column = (id: string, x: number, y = 0): Column => ({
  id,
  workflowId: 'wf1',
  name: id,
  position: 1,
  x,
  y,
  kind: 'manual',
  category: 'started',
  color: 'gray',
  prompt: '',
  canEdit: false,
  session: 'item',
  onEnter: [],
  onLeave: [],
  ...stamped,
});

const transition = (
  id: string,
  from: string,
  to: string,
  trigger: Transition['trigger'] = 'manual',
): Transition => ({
  id,
  workflowId: 'wf1',
  fromColumnId: from,
  toColumnId: to,
  name: `${from} to ${to}`,
  trigger,
  prompt: '',
  formLabel: null,
  before: [],
  after: [],
  ...stamped,
});

describe('nodesFrom and edgesFrom', () => {
  it('puts each column where it was left', () => {
    const todo = column('todo', 0);
    const doing = column('doing', 300, 40);

    expect(nodesFrom([todo, doing])).toEqual([
      {
        id: 'todo',
        type: 'column',
        position: {x: 0, y: 0},
        data: {column: todo},
      },
      {
        id: 'doing',
        type: 'column',
        position: {x: 300, y: 40},
        data: {column: doing},
      },
    ]);
  });

  it("draws each transition as a named arrow, moving when it isn't the person's", () => {
    const start = transition('t1', 'todo', 'doing');
    const finish = transition('t2', 'doing', 'review', 'agent_finished');

    expect(edgesFrom([start, finish])).toEqual([
      {
        id: 't1',
        source: 'todo',
        target: 'doing',
        label: 'todo to doing',
        markerEnd: {type: MarkerType.ArrowClosed},
        animated: false,
        data: {transition: start},
      },
      {
        id: 't2',
        source: 'doing',
        target: 'review',
        label: 'doing to review',
        markerEnd: {type: MarkerType.ArrowClosed},
        animated: true,
        data: {transition: finish},
      },
    ]);
    expect(edgesFrom([transition('t3', 'a', 'b', 'auto')])[0]?.animated).toBe(
      true,
    );
  });

  it('draws the second of two transitions between the same columns below them', () => {
    const edges = edgesFrom([
      transition('t1', 'doing', 'review'),
      transition('t2', 'todo', 'doing'),
      transition('t3', 'review', 'doing'),
    ]);

    expect(
      edges.map(e => [e.id, e.sourceHandle ?? null, e.targetHandle ?? null]),
    ).toEqual([
      ['t1', null, null],
      ['t2', null, null],
      ['t3', 'back', 'back'],
    ]);
  });
});

describe('nextSpot', () => {
  it('is right of the rightmost column, at the top; or the start when there is none', () => {
    expect(nextSpot([])).toEqual({x: 0, y: 0});
    expect(nextSpot([column('a', 600, 80), column('b', 100, 0)])).toEqual({
      x: 880,
      y: 0,
    });
  });
});

describe('canConnect', () => {
  const ways = [transition('t1', 'a', 'b')];

  it('takes one transition each way between two columns', () => {
    expect(canConnect(ways, 'b', 'a')).toBe(true);
    expect(canConnect(ways, 'a', 'b')).toBe(false);
  });

  it("doesn't lead a column back into itself", () => {
    expect(canConnect([], 'a', 'a')).toBe(false);
  });
});

describe('actions', () => {
  it('offers gates only where a move can still be refused', () => {
    const all = actionTypesFor(true).map(a => a.type);
    const afterwards = actionTypesFor(false).map(a => a.type);

    expect(all).toEqual(ACTION_TYPES.map(a => a.type));
    expect(all).toEqual([
      'approve',
      'send_prompt',
      'run_check',
      'test_cases_passed',
      'questions_answered',
    ]);
    expect(afterwards).toEqual(['approve', 'send_prompt']);
  });

  it('says what each one takes besides its type', () => {
    expect(fieldsOf('send_prompt')).toEqual(['text']);
    expect(fieldsOf('run_check')).toEqual(['command']);
    for (const type of [
      'approve',
      'test_cases_passed',
      'questions_answered',
    ] as const) {
      expect(fieldsOf(type)).toEqual([]);
    }
  });

  it('makes each one from what was typed, trimmed', () => {
    expect(
      actionOf('send_prompt', {
        text: ' Name your branch {task.type}/ivan-{counter}-{task.slug}. ',
      }),
    ).toEqual({
      type: 'send_prompt',
      text: 'Name your branch {task.type}/ivan-{counter}-{task.slug}.',
    });
    expect(actionOf('send_prompt', {text: ' Read it '})).toEqual({
      type: 'send_prompt',
      text: 'Read it',
    });
    expect(actionOf('run_check', {command: ' vp test '})).toEqual({
      type: 'run_check',
      command: 'vp test',
    });
    expect(actionOf('approve', {text: 'ignored'})).toEqual({type: 'approve'});
    expect(actionOf('test_cases_passed')).toEqual({type: 'test_cases_passed'});
  });

  it('makes none while a field it needs is blank, but a check runs nothing without a command', () => {
    expect(actionOf('send_prompt', {text: '  '})).toBeNull();
    expect(actionOf('send_prompt', {})).toBeNull();
    expect(actionOf('run_check', {command: ' '})).toEqual({
      type: 'run_check',
      command: null,
    });
  });

  it('reads each one on one line', () => {
    expect(
      [
        {type: 'approve'},
        {type: 'send_prompt', text: 'Read it'},
        {type: 'run_check', command: null},
        {type: 'run_check', command: 'vp test'},
        {type: 'test_cases_passed'},
        {type: 'questions_answered'},
      ].map(a => actionText(a as Parameters<typeof actionText>[0])),
    ).toEqual([
      'Approve',
      'Tell the agent: Read it',
      'Gate: run nothing',
      'Gate: run `vp test`',
      'Gate: test cases passed',
      'Gate: questions answered',
    ]);
  });
});

describe('column colours', () => {
  it('offers the palette by name, gray first, each its own colour', () => {
    expect(COLUMN_COLORS.map(c => c.value)).toEqual([
      'gray',
      'red',
      'orange',
      'amber',
      'green',
      'teal',
      'blue',
      'indigo',
      'purple',
      'pink',
    ]);
    expect(new Set(COLUMN_COLORS.map(c => c.hex)).size).toBe(10);
  });

  it('shows a column in its own colour', () => {
    expect(hexOf('teal')).toBe('#14b8a6');
    expect(hexOf('pink')).toBe('#ec4899');
  });
});

describe('column sessions', () => {
  it("offers each session a column's agent can work in, the work item's own first", () => {
    expect(COLUMN_SESSIONS.map(s => s.value)).toEqual([
      'item',
      'column',
      'each_time',
    ]);
  });
});
