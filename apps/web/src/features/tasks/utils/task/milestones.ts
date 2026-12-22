// A task's milestones with their work items under them, as its page shows
// them, and how many of each one's work items are done.
import type {Milestone, WorkItem} from '@/lib/api';

export interface MilestoneGroup {
  /** `null` for the work items in no milestone. */
  milestone: Milestone | null;
  /** By number, the order they are done in. */
  items: WorkItem[];
  done: {count: number; of: number};
}

/**
 * Each milestone, by number, with its work items; then the work items in
 * no milestone, if there are any.
 */
export function groupByMilestone(
  milestones: readonly Milestone[],
  items: readonly WorkItem[],
): MilestoneGroup[] {
  const byNumber = [...items].sort((a, b) => a.number - b.number);
  const group = (
    milestone: Milestone | null,
    its: WorkItem[],
  ): MilestoneGroup => ({
    milestone,
    items: its,
    done: {
      count: its.filter(i => i.status === 'done').length,
      of: its.length,
    },
  });
  const known = new Set(milestones.map(m => m.id));
  const groups = [...milestones]
    .sort((a, b) => a.number - b.number)
    .map(m =>
      group(
        m,
        byNumber.filter(i => i.milestoneId === m.id),
      ),
    );
  const none = byNumber.filter(
    i => i.milestoneId === null || !known.has(i.milestoneId),
  );
  return none.length > 0 ? [...groups, group(null, none)] : groups;
}

/** What the Work items head says, like `3 of 7 done`. Nothing when there are none. */
export function workMeta(items: ReadonlyArray<Pick<WorkItem, 'status'>>) {
  if (items.length === 0) return '';
  const done = items.filter(i => i.status === 'done').length;
  return `${done} of ${items.length} done`;
}
