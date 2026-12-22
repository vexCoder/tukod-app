import type {FilterOption} from '@tukod/ui';
import type {Task, TaskType} from '@/lib/api';

/** The kinds of change a task can be, in the order they are offered. */
export const TASK_TYPES = [
  'feat',
  'fix',
  'chore',
  'docs',
  'refactor',
  'test',
] as const satisfies readonly TaskType[];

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
