// Workflows as the API hands them over, built small for the unit tests: a
// column, a named agent, a node or a wire, each with only what a test says
// and the rest as a new one has it.
import type {
  CodingAgent,
  Column,
  NodePort,
  NodeTypeInfo,
  Wire,
  Workflow,
  WorkflowAgent,
  WorkflowNode,
} from '@/lib/api';
import {NODE_TYPES} from '@/testing/fake-backend';

const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};

/** Every kind of node, as the catalog has them. */
export const TYPES: NodeTypeInfo[] = NODE_TYPES;

/** The coding agents, as the backend lists them: Claude Code's modes, models and efforts. */
export const CODING_AGENTS: CodingAgent[] = [
  {
    id: 'claude-code',
    name: 'Claude Code',
    modes: [
      {id: 'default', name: 'Ask'},
      {id: 'auto', name: 'Auto'},
      {id: 'plan', name: 'Plan'},
      {id: 'acceptEdits', name: 'Accept edits'},
      {id: 'dontAsk', name: "Don't ask"},
      {id: 'bypassPermissions', name: 'Bypass permissions'},
    ],
    models: [
      {id: 'opus', name: 'Opus'},
      {id: 'sonnet', name: 'Sonnet'},
      {id: 'haiku', name: 'Haiku'},
    ],
    efforts: [
      {id: 'low', name: 'Low'},
      {id: 'medium', name: 'Medium'},
      {id: 'high', name: 'High'},
    ],
  },
];

export function column(id: string, fields: Partial<Column> = {}): Column {
  return {
    id,
    workflowId: 'wf',
    name: id,
    position: 1,
    category: 'started',
    color: 'gray',
    ...stamped,
    ...fields,
  };
}

export function agent(
  id: string,
  fields: Partial<WorkflowAgent> = {},
): WorkflowAgent {
  return {
    id,
    workflowId: 'wf',
    name: id,
    position: 1,
    agent: 'claude-code',
    mode: 'auto',
    model: null,
    effort: null,
    scope: 'item',
    instructions: '',
    forkFromAgentId: null,
    ...stamped,
    ...fields,
  };
}

/** A node of the type, set to the type's defaults and then `config`. */
export function node(
  id: string,
  type: string,
  config: Record<string, unknown> = {},
  at: {x?: number; y?: number} = {},
): WorkflowNode {
  const info = TYPES.find(t => t.type === type);
  if (!info) throw new Error(`No node type "${type}".`);
  return {
    id,
    workflowId: 'wf',
    kind: info.kind,
    type,
    config: {...info.defaults, ...config},
    x: at.x ?? 0,
    y: at.y ?? 0,
    ...stamped,
  };
}

export function wire(
  id: string,
  from: string,
  to: string,
  port: NodePort = 'out',
): Wire {
  return {
    id,
    workflowId: 'wf',
    fromNodeId: from,
    fromPort: port,
    toNodeId: to,
    ...stamped,
  };
}

export function workflow(
  parts: Partial<Omit<Workflow, 'workflow'>> & {taskId?: string | null} = {},
): Workflow {
  const {taskId = null, ...rest} = parts;
  return {
    workflow: {
      id: 'wf',
      name: 'Default',
      taskId,
      copiedFromId: null,
      ...stamped,
    },
    columns: [],
    agents: [],
    nodes: [],
    wires: [],
    ...rest,
  };
}
