// The Columns and Agents tabs' rows (handover §6): what each column counts
// as and how many nodes use it; how each named agent is set up and how many
// nodes tell it something.
import type {
  CodingAgent,
  CodingAgentChoice,
  Column,
  WorkflowAgent,
  WorkflowNode,
} from '@/lib/api';
import {textsIn} from './summary';

/** What a column counts as, faint on its row. */
export function columnLine(column: Pick<Column, 'category'>): string {
  if (column.category === 'done') return 'done: moving a task here approves it';
  return column.category === 'unstarted' ? 'new tasks start here' : 'started';
}

/** The nodes whose settings name the column. */
export function nodesUsing(
  columnId: string,
  nodes: readonly WorkflowNode[],
): number {
  return nodes.filter(
    ({config}) =>
      config.columnId === columnId ||
      config.fromColumnId === columnId ||
      textsIn(config, 'columnIds').includes(columnId),
  ).length;
}

/** The Sends that go to the agent. */
export function sendsTo(
  agentId: string,
  nodes: readonly WorkflowNode[],
): number {
  return nodes.filter(n => n.type === 'send' && n.config.agentId === agentId)
    .length;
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

/** What a column is, as its editor holds it. */
export type ColumnDraft = Pick<Column, 'name' | 'color' | 'category'>;

/** A column as its editor opens; a new one is started. */
export function draftOf(column: Column | null): ColumnDraft {
  return {
    name: column?.name ?? '',
    color: column?.color ?? 'gray',
    category: column?.category ?? 'started',
  };
}
