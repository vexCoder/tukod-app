import type {FilterOption} from '@tukod/ui';
import type {Task, TaskType} from '@/lib/api';
import {STATUS_GROUPS} from './status';

/** The kinds of change a task can be, in the order they are offered. */
export const TASK_TYPES = [
  'feat',
  'fix',
  'chore',
  'docs',
  'refactor',
  'test',
] as const satisfies readonly TaskType[];

/** What the Tasks list shows: the types and statuses picked. None picked shows all. */
export interface TaskFilters {
  types: string[];
  statuses: string[];
}

export const NO_FILTERS: TaskFilters = {types: [], statuses: []};

/** The tasks of a type picked and in a status picked, in the order given. */
export function filterTasks<T extends Pick<Task, 'type' | 'status'>>(
  tasks: readonly T[],
  {types, statuses}: TaskFilters,
): T[] {
  return tasks.filter(
    task =>
      (types.length === 0 || types.includes(task.type)) &&
      (statuses.length === 0 || statuses.includes(task.status)),
  );
}

/** Every type, with how many of the tasks are of it. */
export function typeOptions(
  tasks: ReadonlyArray<Pick<Task, 'type'>>,
): FilterOption[] {
  return TASK_TYPES.map(type => ({
    value: type,
    label: type,
    count: tasks.filter(t => t.type === type).length,
  }));
}

/** Every status, in the list's order, with how many of the tasks are in it. */
export function statusOptions(
  tasks: ReadonlyArray<Pick<Task, 'status'>>,
): FilterOption[] {
  return STATUS_GROUPS.map(({status, title}) => ({
    value: status,
    label: title,
    count: tasks.filter(t => t.status === status).length,
  }));
}
