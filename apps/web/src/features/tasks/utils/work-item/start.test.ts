import {describe, expect, it} from 'vite-plus/test';
import type {WorkflowNode} from '@/lib/api';
import {
  agentSession as session,
  boardColumn as column,
  boardItem as item,
} from '../../testing/records';
import {canStart} from './start';

const at = new Date('2026-11-30T14:04:00');

function node(
  type: string,
  config: WorkflowNode['config'],
  kind: WorkflowNode['kind'] = 'event',
): WorkflowNode {
  return {
    id: `node-${type}`,
    workflowId: 'board',
    kind,
    type,
    config,
    x: 0,
    y: 0,
    createdAt: at,
    updatedAt: at,
  };
}

const columns = [
  column('todo', 'unstarted'),
  column('doing', 'started'),
  column('done', 'done'),
];
const board = {columns, nodes: [node('start', {columnId: 'todo'})]};
const ready = {board, problems: [], locked: false};

describe('canStart', () => {
  it('is true for an idle work item in the column the workflow’s Start watches', () => {
    expect(canStart({...ready, item: item(1, {columnId: 'todo'})})).toBe(true);
  });

  it('is false in a column no Start watches', () => {
    expect(canStart({...ready, item: item(1, {columnId: 'doing'})})).toBe(
      false,
    );
    expect(canStart({...ready, item: item(1)})).toBe(false);
  });

  it('watches the first column not started yet when the Start names none', () => {
    const any = {columns, nodes: [node('start', {columnId: null})]};
    expect(
      canStart({...ready, board: any, item: item(1, {columnId: 'todo'})}),
    ).toBe(true);
    expect(
      canStart({...ready, board: any, item: item(1, {columnId: 'done'})}),
    ).toBe(false);
  });

  it('is false with no Start event, or only another kind of node', () => {
    const none = {
      columns,
      nodes: [node('start', {columnId: 'todo'}, 'action')],
    };
    expect(
      canStart({...ready, board: none, item: item(1, {columnId: 'todo'})}),
    ).toBe(false);
  });

  it('is false while one of its agents works or waits on you, true once idle again', () => {
    for (const status of ['working', 'waiting'] as const) {
      expect(
        canStart({
          ...ready,
          item: item(1, {columnId: 'todo', sessions: [session('s1', status)]}),
        }),
      ).toBe(false);
    }
    expect(
      canStart({
        ...ready,
        item: item(1, {columnId: 'todo', sessions: [session('s1', 'idle')]}),
      }),
    ).toBe(true);
  });

  it('is false while the workflow has an error, or isn’t checked yet; a warning doesn’t stop it', () => {
    const todo = item(1, {columnId: 'todo'});
    expect(canStart({...ready, item: todo, problems: [{level: 'error'}]})).toBe(
      false,
    );
    expect(canStart({...ready, item: todo, problems: undefined})).toBe(false);
    expect(
      canStart({...ready, item: todo, problems: [{level: 'warning'}]}),
    ).toBe(true);
  });

  it('is false once the task can only be read', () => {
    expect(
      canStart({...ready, locked: true, item: item(1, {columnId: 'todo'})}),
    ).toBe(false);
  });
});
