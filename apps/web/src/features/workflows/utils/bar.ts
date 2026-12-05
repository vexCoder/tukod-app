// The editor's window bar (handover §6, The window; §7): the faint line
// under a workflow's name, saying how many tasks use it.
import type {Workflow, WorkflowSummary} from '@/lib/api';

/** How many tasks a saved workflow is used by, as words: `no tasks`, `1 task`, `3 tasks`. */
export function tasksUsing(count: number): string {
  if (count === 0) return 'no tasks';
  return `${count} ${count === 1 ? 'task' : 'tasks'}`;
}

/** What the workflow is, faint beside its name: `workflow · used by 3 tasks`. */
export function workflowLine(
  workflow: Workflow['workflow'],
  saved: readonly WorkflowSummary[],
): string {
  const usedBy = saved.find(w => w.id === workflow.id)?.usedBy ?? 0;
  return `workflow · used by ${tasksUsing(usedBy)}`;
}
