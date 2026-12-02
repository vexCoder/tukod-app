// The Columns and Agents tabs' rows (handover §6): what each column counts
// as and how many nodes use it; how each named agent is set up and how many
// Sends go to it.
import type {
  CodingAgent,
  Column,
  ColumnColor,
  Workflow,
  WorkflowAgent,
  WorkflowNode,
} from '@/lib/api';

/** What a column counts as, faint on its row. */
export function columnLine(column: Column, columns: readonly Column[]): string {
  if (column.category === 'done') return 'done: items here are finished';
  if (column.category === 'unstarted') {
    const landing = columns.find(c => c.category === 'unstarted');
    return landing?.id === column.id ? 'new items land here' : 'not started';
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

/** The Send nodes that go to the agent. */
export function sendsTo(
  agentId: string,
  nodes: readonly WorkflowNode[],
): number {
  return nodes.filter(n => n.type === 'send' && n.config.agentId === agentId)
    .length;
}

/** The first Send that goes to the agent, by its id; none when no Send does. */
export function firstSendTo(
  agentId: string,
  nodes: readonly WorkflowNode[],
): string | null {
  return (
    nodes.find(n => n.type === 'send' && n.config.agentId === agentId)?.id ??
    null
  );
}

/** A count and what it counts, like `1 node` or `4 nodes`. */
export function counted(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/**
 * How a named agent is set up, faint on its row: `Claude Code · plan · high
 * · one per task`, in its coding agent's words; an id the coding agent
 * doesn't name shows as it is, and its own defaults not at all.
 */
export function agentLine(
  agent: WorkflowAgent,
  codingAgents: readonly CodingAgent[],
): string {
  const coding = codingAgents.find(c => c.id === agent.agent);
  const named = (
    choices: CodingAgent['modes'] | undefined,
    id: string | null,
  ): string | null =>
    id === null
      ? null
      : (choices?.find(c => c.id === id)?.name.toLowerCase() ?? id);
  return [
    coding?.name ?? agent.agent,
    named(coding?.modes, agent.mode),
    named(coding?.efforts, agent.effort),
    agent.scope === 'item' ? 'one per item' : 'one per task',
  ]
    .filter((part): part is string => part !== null && part !== '')
    .join(' · ');
}

/** What a column is, as its editor's checks set it. */
export interface ColumnDraft {
  name: string;
  color: ColumnColor;
  /** New items land here. */
  landing: boolean;
  /** Items here are finished. */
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
    landing: columnLine(column, columns) === 'new items land here',
    done: column.category === 'done',
  };
}

/** The category the checks give: done, not started where new items land, or started. */
export function categoryOf(
  draft: Pick<ColumnDraft, 'landing' | 'done'>,
): Column['category'] {
  if (draft.done) return 'done';
  return draft.landing ? 'unstarted' : 'started';
}

/**
 * The other columns to change when this one takes new items: new items land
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

/** The agents another can fork from: the others with the same coding agent. */
export function forkChoices(
  agent: Pick<WorkflowAgent, 'id' | 'agent'> | null,
  profile: string,
  whole: Workflow,
): WorkflowAgent[] {
  return whole.agents.filter(a => a.id !== agent?.id && a.agent === profile);
}
