import type {Task, TaskStatus} from '@/lib/api';

/** Being planned or worked on: what the sidebar lists under Active tasks. */
export function isActive(task: Pick<Task, 'status'>): boolean {
  return task.status === 'planning' || task.status === 'in_progress';
}

/** The Tasks list's groups, in order, each with its heading. */
export const STATUS_GROUPS: ReadonlyArray<{status: TaskStatus; title: string}> =
  [
    {status: 'in_progress', title: 'In progress'},
    {status: 'planning', title: 'Planning'},
    {status: 'done', title: 'Done'},
    {status: 'approved', title: 'Approved'},
    {status: 'cancelled', title: 'Cancelled'},
  ];

/**
 * The tasks in each status's group, in the groups' order, leaving out empty
 * ones. Each group lists its newest task first.
 */
export function groupByStatus<T extends Pick<Task, 'status' | 'number'>>(
  tasks: readonly T[],
): Array<{status: TaskStatus; title: string; tasks: T[]}> {
  return STATUS_GROUPS.map(group => ({
    ...group,
    tasks: tasks
      .filter(t => t.status === group.status)
      .sort((a, b) => b.number - a.number),
  })).filter(group => group.tasks.length > 0);
}

/** Where a task's row opens it: its plan while it is planned, its board after. */
export function pageOf(task: Pick<Task, 'status'>): 'plan' | 'board' {
  return task.status === 'planning' ? 'plan' : 'board';
}

/** The key the project's next task gets: one past its highest number, like TUK-13. */
export function nextKey(
  projectKey: string,
  tasks: ReadonlyArray<Pick<Task, 'number'>>,
): string {
  return `${projectKey}-${Math.max(0, ...tasks.map(t => t.number)) + 1}`;
}
