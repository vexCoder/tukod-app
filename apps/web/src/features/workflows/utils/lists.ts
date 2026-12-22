// The Columns and Agents tabs' rows (handover §6): what each column counts
// as, who gets its comments and how many nodes use it; how each named agent
// is set up and how many nodes tell it something.
import type {
  CodingAgent,
  CodingAgentChoice,
  Column,
  ColumnColor,
  WorkflowAgent,
  WorkflowNode,
} from '@/lib/api';

/** What a column counts as, faint on its row. */
export function columnLine(column: Column, columns: readonly Column[]): string {
  if (column.category === 'done') return 'done: moving a task here approves it';
  if (column.category === 'unstarted') {
    const landing = columns.find(c => c.category === 'unstarted');
    return landing?.id === column.id ? 'new tasks land here' : 'not started';
  }
  return 'started';
}

/** The nodes whose settings name the column. */
export function nodesUsing(
  columnId: string,
  nodes: readonly WorkflowNode[],
): number {
  return nodes.filter(
    n => n.config.columnId === columnId || n.config.fromColumnId === columnId,
  ).length;
}

/** Whether the node tells the agent something: a Send to it, or its Do work items. */
const tells = (node: WorkflowNode, agentId: string) =>
  node.config.agentId === agentId &&
  (node.type === 'do_work_items' ||
    (node.type === 'send' && node.config.to !== 'column'));

/** The Sends that go to the agent, and the Do work items it does. */
export function sendsTo(
  agentId: string,
  nodes: readonly WorkflowNode[],
): number {
  return nodes.filter(n => tells(n, agentId)).length;
}

/** The first node that tells the agent something, by its id; none when none does. */
export function firstSendTo(
  agentId: string,
  nodes: readonly WorkflowNode[],
): string | null {
  return nodes.find(n => tells(n, agentId))?.id ?? null;
}

/** A count and what it counts, like `1 node` or `4 nodes`. */
export function counted(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/**
 * How a named agent is set up, faint on its row: `Claude Code · plan ·
 * high`, in its coding agent's words; an id the coding agent
 * doesn't name shows as it is, and its own defaults not at all.
 */
export function agentLine(
  agent: WorkflowAgent,
  codingAgents: readonly CodingAgent[],
): string {
  const coding = codingAgents.find(c => c.id === agent.agent);
  const named = (
    choices: readonly CodingAgentChoice[] | undefined,
    id: string | null,
  ): string | null =>
    id === null
      ? null
      : (choices?.find(c => c.id === id)?.name.toLowerCase() ?? id);
  return [
    coding?.name ?? agent.agent,
    named(coding?.options?.modes, agent.mode),
    named(coding?.options?.efforts, agent.effort),
  ]
    .filter((part): part is string => part !== null && part !== '')
    .join(' · ');
}

/** What a column is, as its editor's checks set it. */
export interface ColumnDraft {
  name: string;
  color: ColumnColor;
  /** The named agent that gets the comments on its tasks. `null` for none. */
  agentId: string | null;
  /** New tasks land here. */
  landing: boolean;
  /** Tasks here are finished. */
  done: boolean;
}

/** A column as its editor opens: what it is now, its category as the two checks. */
export function draftOf(
  column: Column,
  columns: readonly Column[],
): ColumnDraft {
  return {
    name: column.name,
    color: column.color,
    agentId: column.agentId,
    landing: columnLine(column, columns) === 'new tasks land here',
    done: column.category === 'done',
  };
}

/** The category the checks give: done, not started where new tasks land, or started. */
export function categoryOf(
  draft: Pick<ColumnDraft, 'landing' | 'done'>,
): Column['category'] {
  if (draft.done) return 'done';
  return draft.landing ? 'unstarted' : 'started';
}

/**
 * The other columns to change when this one takes new tasks: new tasks land
 * in only one column, so the others that were not started become started.
 */
export function othersToStart(
  columnId: string | null,
  draft: Pick<ColumnDraft, 'landing' | 'done'>,
  columns: readonly Column[],
): string[] {
  if (categoryOf(draft) !== 'unstarted') return [];
  return columns
    .filter(c => c.id !== columnId && c.category === 'unstarted')
    .map(c => c.id);
}
