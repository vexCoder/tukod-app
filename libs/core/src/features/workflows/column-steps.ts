import type {ColumnRecord, WorkflowNodeRecord} from '@tukod/infra-db';
import type {Workflow} from './workflow.service';

/** What a workflow does as a task comes into one of its columns. */
export interface ColumnSteps {
  column: ColumnRecord;
  /** What it tells which agents, in order. */
  sends: Array<{agent: string; text: string}>;
  /** It needs every work item done first. */
  needsAllDone: boolean;
}

/**
 * What coming into each column sets off, read from the workflow as it is
 * drawn. A check about anything but the column could go either way, so what
 * comes after both ways counts.
 */
export function columnSteps(board: Workflow): ColumnSteps[] {
  return board.columns.map(column => {
    const reached = reachedBy(board, column, 'task_moved');
    const sends = reached.flatMap(({type, config}) => {
      const agent = board.agents.find(a => a.id === config.agentId);
      const text = typeof config.text === 'string' ? config.text.trim() : '';
      return type === 'send' && agent && text !== ''
        ? [{agent: agent.name, text}]
        : [];
    });
    const checked = reachedBy(board, column, 'before_task_moved');
    const needsAllDone = checked.some(
      node =>
        node.type === 'work_items_done' &&
        after(board, node, 'no').some(next => next.type === 'refuse'),
    );
    return {column, sends, needsAllDone};
  });
}

/**
 * The column where a task's work is done: the first one that isn't To do or
 * Done where an agent is told something as a task comes in. `null` if there
 * is none.
 */
export function workColumn(board: Workflow): ColumnRecord | null {
  return (
    columnSteps(board).find(
      ({column, sends}) => column.category === 'started' && sends.length > 0,
    )?.column ?? null
  );
}

/** Every node a move into the column could come to, from events of a type. */
function reachedBy(
  board: Workflow,
  column: ColumnRecord,
  type: string,
): WorkflowNodeRecord[] {
  const queue = board.nodes.filter(n => n.kind === 'event' && n.type === type);
  const seen = new Set<string>();
  const reached: WorkflowNodeRecord[] = [];
  while (queue.length > 0) {
    const node = queue.shift() as WorkflowNodeRecord;
    if (seen.has(node.id)) continue;
    seen.add(node.id);
    reached.push(node);
    for (const port of waysOut(node, column, type)) {
      queue.push(...after(board, node, port));
    }
  }
  return reached;
}

function waysOut(
  {type, kind, config}: WorkflowNodeRecord,
  column: ColumnRecord,
  event: string,
): Array<'out' | 'yes' | 'no'> {
  if (kind !== 'condition') return ['out'];
  // Where it comes from could be any other column, and it's still there
  // before it moves.
  const now = event === 'before_task_moved' && config.which !== 'to';
  if (type !== 'column_is' || config.which === 'from' || now) {
    return ['yes', 'no'];
  }
  const picked = Array.isArray(config.columnIds) ? config.columnIds : [];
  return [picked.includes(column.id) ? 'yes' : 'no'];
}

/** The nodes wired to one of a node's ways out. */
export function after(
  board: Workflow,
  node: WorkflowNodeRecord,
  port: 'out' | 'yes' | 'no',
): WorkflowNodeRecord[] {
  return board.wires
    .filter(w => w.fromNodeId === node.id && w.fromPort === port)
    .flatMap(w => board.nodes.find(n => n.id === w.toNodeId) ?? []);
}
