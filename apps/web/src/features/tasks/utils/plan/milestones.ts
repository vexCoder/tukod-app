// A task's milestones with their work items under them, as the plan shows
// them, and how many of each one's work items are done.
import type {BoardWorkItem, Column, Milestone} from '@/lib/api';

export interface MilestoneGroup {
  /** `null` for the work items in no milestone. */
  milestone: Milestone | null;
  /** By number. */
  items: BoardWorkItem[];
  /** How many of its work items are in a done column, of how many. */
  done: {count: number; of: number};
}

/**
 * Each milestone, by number, with its work items; then the work items in
 * no milestone, if there are any.
 */
export function groupByMilestone(
  milestones: readonly Milestone[],
  items: readonly BoardWorkItem[],
  columns: ReadonlyArray<Pick<Column, 'id' | 'category'>>,
): MilestoneGroup[] {
  const byNumber = [...items].sort((a, b) => a.number - b.number);
  const doneColumns = new Set(
    columns.filter(c => c.category === 'done').map(c => c.id),
  );
  const group = (
    milestone: Milestone | null,
    its: BoardWorkItem[],
  ): MilestoneGroup => ({
    milestone,
    items: its,
    done: {
      count: its.filter(i => i.columnId !== null && doneColumns.has(i.columnId))
        .length,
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

/** What the Milestones head says, like `2 · 7 work items`. Nothing when there are neither. */
export function milestonesMeta(
  milestones: readonly Milestone[],
  items: readonly BoardWorkItem[],
): string {
  if (milestones.length === 0 && items.length === 0) return '';
  const work = items.length === 1 ? 'work item' : 'work items';
  return `${milestones.length} · ${items.length} ${work}`;
}
