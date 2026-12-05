// Whether a work item's page offers Start: the same start as its card's,
// shown only while it would do something.
import type {
  BoardWorkItem,
  Workflow,
  WorkflowNode,
  WorkflowProblem,
} from '@/lib/api';

export interface CanStartInput {
  item: Pick<BoardWorkItem, 'columnId' | 'sessions'>;
  board: Pick<Workflow, 'columns' | 'nodes'>;
  /** What is wrong with the task's workflow; `undefined` until known. */
  problems: ReadonlyArray<Pick<WorkflowProblem, 'level'>> | undefined;
  /** The task can only be read: cancelled or approved. */
  locked: boolean;
}

/**
 * The column a Start event watches, as the runner reads it: the one it
 * names, else the first column not started yet.
 */
function watchedBy(
  node: Pick<WorkflowNode, 'config'>,
  board: CanStartInput['board'],
): string | undefined {
  const named = node.config.columnId;
  return typeof named === 'string'
    ? named
    : board.columns.find(c => c.category === 'unstarted')?.id;
}

/**
 * The work item can start now: its task can change, its workflow has no
 * errors, none of its agents is working or waiting, and a Start event of the
 * workflow watches the column it is in. A failed or stopped item, idle
 * again, can start again.
 */
export function canStart({
  item,
  board,
  problems,
  locked,
}: CanStartInput): boolean {
  if (locked || problems === undefined) return false;
  if (problems.some(p => p.level === 'error')) return false;
  if (item.sessions.some(s => s.status !== 'idle')) return false;
  if (item.columnId === null) return false;
  return board.nodes.some(
    node =>
      node.kind === 'event' &&
      node.type === 'start' &&
      watchedBy(node, board) === item.columnId,
  );
}
