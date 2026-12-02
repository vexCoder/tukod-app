// Whether the task shown can only be read, and why: a cancelled task's pages
// and an approved one's can. Nothing on them is added, edited, moved,
// started or answered.
import {createContext, useContext} from 'react';
import type {Task} from '@/lib/api';

/**
 * Why the task shown can only be read: it was cancelled (it can come back),
 * or approved (its folders are gone). `null` while it can be changed.
 */
export type LockedBy = 'cancelled' | 'approved' | null;

/** Set around a task's pages: why they can only be read, if they can. */
export const ReadOnly = createContext<LockedBy>(null);

/** Why the task's pages can only be read: cancelled first, as it says more. */
export function lockedBy(
  task: Pick<Task, 'cancelledAt' | 'approvedAt'>,
): LockedBy {
  if (task.cancelledAt !== null) return 'cancelled';
  return task.approvedAt !== null ? 'approved' : null;
}

/** The task shown can only be read. */
export function useReadOnly(): boolean {
  return useContext(ReadOnly) !== null;
}

/** Why the task shown can only be read, if it can. */
export function useLockedBy(): LockedBy {
  return useContext(ReadOnly);
}
