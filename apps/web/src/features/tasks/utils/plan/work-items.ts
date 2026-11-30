// A task's work items on its board, as the plan reads them: what each one's
// agent is doing, the column it is in, and what changed between two reads.
import type {ChatStatus} from '@tukod/ui';
import type {BoardWorkItem, Column, Workflow} from '@/lib/api';

/**
 * What the work item's agents are doing: waiting on the person if any one
 * is, else working if any one is, else idle.
 */
export function sessionOf(item: Pick<BoardWorkItem, 'sessions'>): ChatStatus {
  if (item.sessions.some(s => s.status === 'waiting')) return 'waiting';
  if (item.sessions.some(s => s.status === 'working')) return 'working';
  return 'idle';
}

/** The board column the work item is in. `null` while it is in none. */
export function columnOf(
  item: Pick<BoardWorkItem, 'columnId'>,
  board: Workflow | null,
): Column | null {
  return board?.columns.find(c => c.id === item.columnId) ?? null;
}

/** The work items that haven't started, by number: the ones Start starts. */
export function unstarted(
  items: readonly BoardWorkItem[],
  board: Workflow | null,
): number[] {
  return items
    .filter(i => columnOf(i, board)?.category === 'unstarted')
    .map(i => i.number)
    .sort((a, b) => a - b);
}

/**
 * Whether the task's status may have changed between the two reads: a work
 * item came or went, moved to another column, or was approved or not.
 */
export function movedOrApproved(
  before: readonly BoardWorkItem[],
  after: readonly BoardWorkItem[],
): boolean {
  if (before.length !== after.length) return true;
  return after.some(item => {
    const was = before.find(b => b.id === item.id);
    return (
      !was ||
      was.columnId !== item.columnId ||
      (was.approvedAt === null) !== (item.approvedAt === null)
    );
  });
}

/**
 * Whether one of the work items' agents ended a turn between the two
 * reads: a session that was working or waiting is idle now.
 */
export function turnEnded(
  before: readonly BoardWorkItem[],
  after: readonly BoardWorkItem[],
): boolean {
  const busy = new Set(
    before.flatMap(i =>
      i.sessions.filter(s => s.status !== 'idle').map(s => s.id),
    ),
  );
  return after.some(i =>
    i.sessions.some(s => s.status === 'idle' && busy.has(s.id)),
  );
}
