// The editor's window bar (handover §6, The window; §7): the faint line
// under a workflow's name, saying how many tasks use a saved one, or which
// saved workflow a task's board was copied from.
import type {Workflow, WorkflowSummary} from '@/lib/api';

/** How many tasks a saved workflow is used by, as words: `no tasks`, `1 task`, `3 tasks`. */
export function tasksUsing(count: number): string {
  if (count === 0) return 'no tasks';
  return `${count} ${count === 1 ? 'task' : 'tasks'}`;
}

/**
 * What the workflow is, faint beside its name: `workflow · used by 3 tasks`
 * for a saved one, `board · copied from Default` for a task's board, or
 * `board` when the workflow it was copied from is gone.
 */
export function workflowLine(
  workflow: Workflow['workflow'],
  saved: readonly WorkflowSummary[],
): string {
  if (workflow.taskId === null) {
    const usedBy = saved.find(w => w.id === workflow.id)?.usedBy ?? 0;
    return `workflow · used by ${tasksUsing(usedBy)}`;
  }
  const from = saved.find(w => w.id === workflow.copiedFromId);
  return from ? `board · copied from ${from.name}` : 'board';
}
