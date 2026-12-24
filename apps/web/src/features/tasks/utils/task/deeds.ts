// What can be done to a task from anywhere, as the command palette offers it.
import type {BoardTask, Workflow} from '@/lib/api';
import type {TaskDeed} from '@/stores/task-deeds';
import {lockedBy} from '../../hooks/read-only';

export interface OfferedDeed {
  deed: TaskDeed;
  /** What it does, like `Move to Review`. */
  says: string;
  /** Offered only once something is typed that names it. */
  onlyTyped: boolean;
}

/**
 * What the task can have done to it now: moved to another column, its agents
 * stopped or continued, and cancelled, archived or deleted. The next column
 * is the only move offered unasked. A cancelled one only comes back or goes,
 * an archived one only goes, and one on its way out has nothing.
 */
export function deedsOf(
  task: BoardTask,
  columns: ReadonlyArray<Pick<Workflow['columns'][number], 'id' | 'name'>>,
): OfferedDeed[] {
  const typed = (says: string, deed: TaskDeed) => ({
    says,
    deed,
    onlyTyped: true,
  });
  const offered = (says: string, deed: TaskDeed) => ({
    says,
    deed,
    onlyTyped: false,
  });
  const archive = typed('Archive…', {kind: 'archive'});
  const remove = typed('Delete task…', {kind: 'delete'});
  switch (lockedBy(task)) {
    case 'cleaning':
      return [];
    case 'archived':
      return [remove];
    case 'cancelled':
      return [offered('Restore task', {kind: 'restore'}), archive, remove];
    case null:
  }
  const at = columns.findIndex(c => c.id === task.columnId);
  return [
    ...columns.flatMap(({id, name}, place) =>
      place === at
        ? []
        : [
            {
              says: `Move to ${name}`,
              deed: {kind: 'move' as const, to: id},
              onlyTyped: at === -1 || place !== at + 1,
            },
          ],
    ),
    ...task.agents.flatMap(({id: agentId, name, running, canContinue}) => {
      if (running) return [offered(`Stop ${name}`, {kind: 'stop', agentId})];
      return canContinue
        ? [offered(`Continue ${name}`, {kind: 'continue', agentId})]
        : [];
    }),
    typed('Cancel task…', {kind: 'cancel'}),
    archive,
    remove,
  ];
}
