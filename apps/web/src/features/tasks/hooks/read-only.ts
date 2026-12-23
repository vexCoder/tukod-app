// Whether the task shown can only be read, and why: a cancelled task's pages
// and an archived one's can, and those of one on its way out. Nothing on them
// is added, edited, moved, started or answered.
import {createContext, useContext} from 'react';
import type {Task} from '@/lib/api';

/**
 * Why the task shown can only be read: it was cancelled (it can come back),
 * it is archived (its folder is gone), or it is being archived or deleted.
 * `null` while it can be changed.
 */
export type LockedBy = 'cancelled' | 'archived' | 'cleaning' | null;

/** Set around a task's pages: why they can only be read, if they can. */
export const ReadOnly = createContext<LockedBy>(null);

/** Why the task's pages can only be read. One that couldn't be archived is open again. */
export function lockedBy(
  task: Pick<Task, 'cancelledAt' | 'archivedAt' | 'cleaning'>,
): LockedBy {
  if (task.archivedAt !== null) return 'archived';
  if (task.cleaning !== null && task.cleaning.error === null) return 'cleaning';
  return task.cancelledAt !== null ? 'cancelled' : null;
}

/** The task shown can only be read. */
export function useReadOnly(): boolean {
  return useContext(ReadOnly) !== null;
}

/** Why the task shown can only be read, if it can. */
export function useLockedBy(): LockedBy {
  return useContext(ReadOnly);
}
