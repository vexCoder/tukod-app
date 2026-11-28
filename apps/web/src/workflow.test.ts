import {MarkerType} from '@xyflow/react';
import {describe, expect, it} from 'vite-plus/test';
import type {Column, Transition} from './api';
import {
  actionOf,
  actionText,
  canConnect,
  edgesFrom,
  nextSpot,
  nodesFrom,
  valueOf,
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
  prompt: '',
  canEdit: false,
  freshSession: false,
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
  it('says what each one needs besides its type', () => {
    expect(valueOf('create_worktree')).toBe('scope');
    expect(valueOf('run_check')).toBe('command');
    expect(valueOf('send_prompt')).toBe('text');
    expect(valueOf('ask_question')).toBe('text');
    expect(valueOf('commit')).toBeNull();
    expect(valueOf('merge')).toBeNull();
  });

  it('makes each one from what was typed', () => {
    expect(actionOf('create_worktree', 'task')).toEqual({
      type: 'create_worktree',
      scope: 'task',
    });
    expect(actionOf('create_worktree', '')).toEqual({
      type: 'create_worktree',
      scope: 'work_item',
    });
    expect(actionOf('run_check', ' pnpm lint ')).toEqual({
      type: 'run_check',
      command: 'pnpm lint',
    });
    expect(actionOf('run_check', ' ')).toEqual({
      type: 'run_check',
      command: null,
    });
    expect(actionOf('send_prompt', ' Read it ')).toEqual({
      type: 'send_prompt',
      text: 'Read it',
    });
    expect(actionOf('commit', 'ignored')).toEqual({type: 'commit'});
  });

  it('makes no prompt or question without its text', () => {
    expect(actionOf('send_prompt', '  ')).toBeNull();
    expect(actionOf('ask_question', '')).toBeNull();
  });

  it('reads each one on one line', () => {
    expect(
      [
        {type: 'create_worktree', scope: 'work_item'},
        {type: 'create_worktree', scope: 'task'},
        {type: 'commit'},
        {type: 'merge'},
        {type: 'remove_worktree'},
        {type: 'run_check', command: null},
        {type: 'run_check', command: 'pnpm lint'},
        {type: 'approve'},
        {type: 'send_prompt', text: 'Read it'},
        {type: 'ask_question', text: 'Which table?'},
      ].map(a => actionText(a as Parameters<typeof actionText>[0])),
    ).toEqual([
      "Create the work item's worktree",
      "Create the task's worktree",
      'Commit',
      'Merge into the task',
      'Remove the worktree',
      "Run the project's tests",
      'Run the check `pnpm lint`',
      'Approve',
      'Tell the agent: Read it',
      'Ask the person: Which table?',
    ]);
  });
});
