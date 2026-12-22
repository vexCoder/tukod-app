import {describe, expect, it} from 'vite-plus/test';
import type {Workflow, WorkflowSummary} from '@/lib/api';
import {projectsUsing, workflowLine} from './bar';

const record = (
  fields: Partial<Workflow['workflow']> = {},
): Workflow['workflow'] => ({
  id: 'wf',
  name: 'Default',
  createdAt: new Date(0),
  updatedAt: new Date(0),
  ...fields,
});
const summary = (
  id: string,
  name: string,
  usedBy: number,
): WorkflowSummary => ({...record({id, name}), usedBy});

describe('projectsUsing', () => {
  it('says none, one project, or how many projects', () => {
    expect(projectsUsing(0)).toBe('no projects');
    expect(projectsUsing(1)).toBe('1 project');
    expect(projectsUsing(3)).toBe('3 projects');
  });
});

describe('workflowLine', () => {
  const saved = [summary('wf', 'Default', 3), summary('other', 'Review', 1)];

  it('says how many projects use a saved workflow', () => {
    expect(workflowLine(record(), saved)).toBe('workflow · used by 3 projects');
    expect(workflowLine(record({id: 'other'}), saved)).toBe(
      'workflow · used by 1 project',
    );
    expect(workflowLine(record({id: 'new'}), saved)).toBe(
      'workflow · used by no projects',
    );
  });
});
