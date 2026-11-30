import type {Task} from '@/lib/api';

/** Being planned or worked on: what the sidebar lists under Active tasks. */
export function isActive(task: Pick<Task, 'status'>): boolean {
  return task.status === 'planning' || task.status === 'in_progress';
}
