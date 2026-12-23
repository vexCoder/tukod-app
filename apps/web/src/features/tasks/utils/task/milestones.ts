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

/** How many work items show beside the page before the rest are folded away. */
const BESIDE = 6;

/**
 * The work items beside the page, in order: all of up to six; of more, the
 * one being done, or next to do, and those after it, and how many are left
 * out.
 */
export function besideItems<Item extends Pick<WorkItem, 'number' | 'status'>>(
  items: readonly Item[],
): {shown: Item[]; more: number} {
  const byNumber = [...items].sort((a, b) => a.number - b.number);
  if (byNumber.length <= BESIDE) return {shown: byNumber, more: 0};
  const active = byNumber.findIndex(item => item.status === 'active');
  const next = byNumber.findIndex(item => item.status !== 'done');
  // All done: from the first.
  const from = Math.max(active === -1 ? next : active, 0);
  const shown = byNumber.slice(from, from + BESIDE);
  return {shown, more: byNumber.length - shown.length};
}

/** What the Work items head says, like `3 of 7 done`. Nothing when there are none. */
export function workMeta(items: ReadonlyArray<Pick<WorkItem, 'status'>>) {
  if (items.length === 0) return '';
  const done = items.filter(i => i.status === 'done').length;
  return `${done} of ${items.length} done`;
}
