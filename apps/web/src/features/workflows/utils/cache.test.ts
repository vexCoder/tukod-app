import {describe, expect, it} from 'vite-plus/test';
import type {Column, Transition, Workflow} from '@/lib/api';
import {
  renamed,
  withColumn,
  withColumnEdit,
  withoutColumn,
  withoutTransition,
  withTransition,
  withTransitionEdit,
} from './cache';

const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};

const column = (id: string, position: number): Column => ({
  id,
  workflowId: 'wf1',
  name: id,
  position,
  x: position * 280,
  y: 0,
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

const transition = (id: string, from: string, to: string): Transition => ({
  id,
  workflowId: 'wf1',
  fromColumnId: from,
  toColumnId: to,
  name: to,
  trigger: 'manual',
  prompt: '',
  formLabel: 'What to fix',
  before: [],
  after: [],
  ...stamped,
});

const todo = column('todo', 0);
const doing = column('doing', 1);
const review = column('review', 2);
const start = transition('t1', 'todo', 'doing');
const finish = transition('t2', 'doing', 'review');
const back = transition('t3', 'review', 'doing');

const workflow: Workflow = {
  workflow: {id: 'wf1', name: 'Default', taskId: null, ...stamped},
  columns: [todo, doing, review],
  transitions: [start, finish, back],
};

describe('a cached workflow, changed as the backend changed it', () => {
  it('takes a new name, trimmed', () => {
    expect(renamed(workflow, '  Review heavy ').workflow.name).toBe(
      'Review heavy',
    );
  });

  it('takes a new column at the right end, and a new transition', () => {
    const done = column('done', 3);
    const approve = transition('t4', 'review', 'done');

    expect(withColumn(workflow, done).columns).toEqual([
      todo,
      doing,
      review,
      done,
    ]);
    expect(withTransition(workflow, approve).transitions).toEqual([
      start,
      finish,
      back,
      approve,
    ]);
  });

  it('changes only what a column edit gives, its name trimmed', () => {
    const changed = withColumnEdit(workflow, 'doing', {
      name: ' Building ',
      color: 'amber',
      x: undefined,
    });

    expect(changed.columns).toEqual([
      todo,
      {...doing, name: 'Building', color: 'amber'},
      review,
    ]);
    expect(changed.transitions).toBe(workflow.transitions);
  });

  it('drops a column with the transitions into it and out of it', () => {
    expect(withoutColumn(workflow, 'review')).toEqual({
      ...workflow,
      columns: [todo, doing],
      transitions: [start],
    });
  });

  it('changes only what a transition edit gives: its name trimmed, a blank form label none', () => {
    const changed = withTransitionEdit(workflow, 't3', {
      name: ' Send back ',
      formLabel: '   ',
      prompt: 'Fix it.',
    });

    expect(changed.transitions).toEqual([
      start,
      finish,
      {...back, name: 'Send back', formLabel: null, prompt: 'Fix it.'},
    ]);
    expect(
      withTransitionEdit(workflow, 't1', {formLabel: ' Why '}).transitions[0]
        ?.formLabel,
    ).toBe('Why');
  });

  it('drops a transition', () => {
    expect(withoutTransition(workflow, 't2').transitions).toEqual([
      start,
      back,
    ]);
  });
});
