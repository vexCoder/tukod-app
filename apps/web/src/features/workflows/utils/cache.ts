// A workflow as the cache keeps it, changed the way the backend just changed
// it, so the editor shows a change at once without asking again. Each edit
// keeps the service's rules: names are trimmed, a node's settings are laid
// over the ones it has, and a node goes with its wires.
import type {
  Column,
  Wire,
  Workflow,
  WorkflowAgent,
  WorkflowNode,
} from '@/lib/api';
import {wiresLeft} from './ways';

type ColumnEdit = Partial<Pick<Column, 'name' | 'category' | 'color'>>;
type AgentEdit = Partial<
  Omit<
    WorkflowAgent,
    'id' | 'workflowId' | 'position' | 'createdAt' | 'updatedAt'
  >
>;
type NodeEdit = {x?: number; y?: number; config?: Record<string, unknown>};

/** Only what was given: tRPC leaves out what wasn't, but a caller might pass `undefined`. */
function given<T extends object>(edit: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(edit).filter(([, value]) => value !== undefined),
  ) as Partial<T>;
}

export function renamed(workflow: Workflow, name: string): Workflow {
  return {...workflow, workflow: {...workflow.workflow, name: name.trim()}};
}

/**
 * There is one column for new tasks and one done one: a column that becomes
 * either takes it over, and the one that was is started.
 */
function takenOver(
  columns: readonly Column[],
  category: Column['category'] | undefined,
): Column[] {
  return columns.map(c =>
    category !== undefined && category !== 'started' && c.category === category
      ? {...c, category: 'started' as const}
      : c,
  );
}

/** With the new column at the right end. */
export function withColumn(workflow: Workflow, column: Column): Workflow {
  return {
    ...workflow,
    columns: [...takenOver(workflow.columns, column.category), column],
  };
}

export function withColumnEdit(
  workflow: Workflow,
  id: string,
  edit: ColumnEdit,
): Workflow {
  const changes = given(edit);
  if (changes.name !== undefined) changes.name = changes.name.trim();
  return {
    ...workflow,
    columns: takenOver(workflow.columns, changes.category).map(c =>
      c.id === id ? {...c, ...changes} : c,
    ),
  };
}

/**
 * With the column at place `to`, 1 being the left end, the others closing
 * up; a place past either end is that end. Each column's position is its
 * place.
 */
export function withColumnAt(
  workflow: Workflow,
  id: string,
  to: number,
): Workflow {
  const column = workflow.columns.find(c => c.id === id);
  if (!column) return workflow;
  const order = workflow.columns.filter(c => c.id !== id);
  order.splice(Math.min(Math.max(to, 1), order.length + 1) - 1, 0, column);
  return {
    ...workflow,
    columns: order.map((c, at) =>
      c.position === at + 1 ? c : {...c, position: at + 1},
    ),
  };
}

/** Without the column, and without the wires out of a switch by it. */
export function withoutColumn(workflow: Workflow, id: string): Workflow {
  return {
    ...workflow,
    columns: workflow.columns.filter(c => c.id !== id),
    wires: workflow.wires.filter(w => w.fromPort !== id),
  };
}

/** With the new agent at the end of the list. */
export function withAgent(workflow: Workflow, agent: WorkflowAgent): Workflow {
  return {...workflow, agents: [...workflow.agents, agent]};
}

export function withAgentEdit(
  workflow: Workflow,
  id: string,
  edit: AgentEdit,
): Workflow {
  const changes = given(edit);
  if (changes.name !== undefined) changes.name = changes.name.trim();
  if (changes.instructions !== undefined)
    changes.instructions = changes.instructions.trim();
  return {
    ...workflow,
    agents: workflow.agents.map(a => (a.id === id ? {...a, ...changes} : a)),
  };
}

/** Without the agent. */
export function withoutAgent(workflow: Workflow, id: string): Workflow {
  return {...workflow, agents: workflow.agents.filter(a => a.id !== id)};
}

export function withNode(workflow: Workflow, node: WorkflowNode): Workflow {
  return {...workflow, nodes: [...workflow.nodes, node]};
}

/**
 * Moved, or with its settings laid over the ones it has. A choice no longer
 * ticked in a switch takes the wires out by it along.
 */
export function withNodeEdit(
  workflow: Workflow,
  id: string,
  edit: NodeEdit,
): Workflow {
  const {config, ...place} = given(edit);
  const was = workflow.nodes.find(n => n.id === id);
  if (!was) return workflow;
  const now = {
    ...was,
    ...place,
    ...(config && {config: {...was.config, ...config}}),
  };
  return {
    ...workflow,
    nodes: workflow.nodes.map(n => (n.id === id ? now : n)),
    wires: config ? wiresLeft(now, workflow) : workflow.wires,
  };
}

/** Without the node, and without the wires into it or out of it. */
export function withoutNode(workflow: Workflow, id: string): Workflow {
  return {
    ...workflow,
    nodes: workflow.nodes.filter(n => n.id !== id),
    wires: workflow.wires.filter(w => w.fromNodeId !== id && w.toNodeId !== id),
  };
}

/** With the wire, unless it is one the workflow has: the same wire comes back for a second try. */
export function withWire(workflow: Workflow, wire: Wire): Workflow {
  if (workflow.wires.some(w => w.id === wire.id)) return workflow;
  return {...workflow, wires: [...workflow.wires, wire]};
}

export function withoutWire(workflow: Workflow, id: string): Workflow {
  return {...workflow, wires: workflow.wires.filter(w => w.id !== id)};
}
