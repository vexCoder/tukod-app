// The editor's window bar (handover §6, The window; §7): the faint line
// under a workflow's name, saying how many projects use it.
import type {Workflow, WorkflowSummary} from '@/lib/api';

/** How many projects run on a saved workflow, as words: `no projects`, `1 project`, `3 projects`. */
export function projectsUsing(count: number): string {
  if (count === 0) return 'no projects';
  return `${count} ${count === 1 ? 'project' : 'projects'}`;
}

/** What the workflow is, faint beside its name: `workflow · used by 3 projects`. */
export function workflowLine(
  workflow: Workflow['workflow'],
  saved: readonly WorkflowSummary[],
): string {
  const usedBy = saved.find(w => w.id === workflow.id)?.usedBy ?? 0;
  return `workflow · used by ${projectsUsing(usedBy)}`;
}
