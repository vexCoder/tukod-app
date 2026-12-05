import {describe, expect, it} from 'vite-plus/test';
import type {Workflow, WorkflowSummary} from '@/lib/api';
import {tasksUsing, workflowLine} from './bar';

const record = (
  fields: Partial<Workflow['workflow']> = {},
): Workflow['workflow'] => ({
  id: 'wf',
  name: 'Default',
  taskId: null,
  copiedFromId: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  ...fields,
});
const summary = (
  id: string,
  name: string,
  usedBy: number,
): WorkflowSummary => ({...record({id, name}), usedBy});

describe('tasksUsing', () => {
  it('says none, one task, or how many tasks', () => {
    expect(tasksUsing(0)).toBe('no tasks');
    expect(tasksUsing(1)).toBe('1 task');
    expect(tasksUsing(3)).toBe('3 tasks');
  });
});

describe('workflowLine', () => {
  const saved = [summary('wf', 'Default', 3), summary('other', 'Review', 1)];

  it('says how many tasks use a saved workflow', () => {
    expect(workflowLine(record(), saved)).toBe('workflow · used by 3 tasks');
    expect(workflowLine(record({id: 'other'}), saved)).toBe(
      'workflow · used by 1 task',
    );
    expect(workflowLine(record({id: 'new'}), saved)).toBe(
      'workflow · used by no tasks',
    );
  });
});
