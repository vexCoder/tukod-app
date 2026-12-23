// Which nodes a chain can have, by the event that starts it: a task's move
// has from and to columns, an agent's event has an agent, and before a move
// nothing may be done but block it.
import type {WireRecord, WorkflowNodeRecord} from '@tukod/infra-db';
import {isNodeType, NODE_TYPES} from './node-types';

/** A workflow's nodes and the wires between them. */
export interface Graph {
  nodes: readonly WorkflowNodeRecord[];
  wires: readonly WireRecord[];
}

/** Why a node can't work where it is, and how to fix it. */
export interface Misfit {
  message: string;
  fix: string;
}

/** Two nodes that can't be wired, and why. */
export interface RefusedWire {
  fromNodeId: string;
  toNodeId: string;
  message: string;
}

/** What the editor needs to know before a wire is let go or a setting picked. */
export interface Wiring {
  /** Every wire that can't work, made or not. */
  refused: RefusedWire[];
  /** The Which column? nodes that can only be on Is in: no move starts their chain. */
  onlyIsIn: string[];
}

const BEFORE_MOVE = 'before_task_moved';
const MOVE_EVENTS = [BEFORE_MOVE, 'task_moved'];
const AGENT_EVENTS = ['session_finished', 'session_stuck', 'question_asked'];

/** A node's name in the editor, like "On task moved". */
export function labelOf({type}: Pick<WorkflowNodeRecord, 'type'>): string {
  return isNodeType(type) ? NODE_TYPES[type].label : type;
}

/** Why the node can't be in a chain that `event` starts. `null` when it can. */
export function misfitOf(
  node: Pick<WorkflowNodeRecord, 'type' | 'kind' | 'config'>,
  event: string,
): Misfit | null {
  const label = labelOf(node);
  const {which} = node.config;
  const ofMove =
    node.type === 'column_is' && (which === 'to' || which === 'from');
  if ((ofMove || node.type === 'moved_by') && !MOVE_EVENTS.includes(event)) {
    return {
      message: `${label} needs a task move.`,
      fix: `Wire it after On task moved or On before move${ofMove ? ', or set it to Is in' : ''}.`,
    };
  }
  if (node.type === 'agent_is' && !AGENT_EVENTS.includes(event)) {
    return {
      message: `${label} needs an agent event.`,
      fix: 'Wire it after On agent finished, On agent failed or On agent question.',
    };
  }
  if (node.type === 'refuse' && event !== BEFORE_MOVE) {
    return {
      message: `${label} only works after On before move.`,
      fix: 'Wire it after On before move.',
    };
  }
  if (
    node.kind === 'action' &&
    node.type !== 'refuse' &&
    event === BEFORE_MOVE
  ) {
    return {
      message: `${label} comes after On before move, which can only check and block.`,
      fix: 'Move it after On task moved instead.',
    };
  }
  return null;
}

/** The node and all that its wires lead to, or lead to it. */
function reach(
  {nodes, wires}: Graph,
  id: string,
  way: 'before' | 'after',
): WorkflowNodeRecord[] {
  const seen = new Set([id]);
  // A set hands out what is added while it is walked, so this goes on until
  // nothing new is reached.
  for (const at of seen) {
    for (const wire of wires) {
      if (way === 'after' && wire.fromNodeId === at) seen.add(wire.toNodeId);
      if (way === 'before' && wire.toNodeId === at) seen.add(wire.fromNodeId);
    }
  }
  return nodes.filter(n => seen.has(n.id));
}

/** The events whose chains reach the node, itself if it is one. */
export function eventsBefore(graph: Graph, nodeId: string) {
  return reach(graph, nodeId, 'before').filter(n => n.kind === 'event');
}

/**
 * Why a wire from one node to another can't be: it goes into an event or
 * back to its own node, or the event that starts the chain can't have the
 * node it goes to, or one further on. `null` when it can. A chain no event
 * starts yet is wired freely.
 */
export function refusalOf(
  graph: Graph,
  {fromNodeId, toNodeId}: Pick<WireRecord, 'fromNodeId' | 'toNodeId'>,
): string | null {
  if (fromNodeId === toNodeId) return "A node can't be wired to itself.";
  const after = reach(graph, toNodeId, 'after');
  if (after.some(n => n.id === toNodeId && n.kind === 'event')) {
    return 'Nothing is wired into an event: it starts a chain.';
  }
  for (const event of eventsBefore(graph, fromNodeId)) {
    for (const node of after) {
      const misfit = misfitOf(node, event.type);
      if (misfit) return misfit.message;
    }
  }
  return null;
}

/** Every wire the graph can't have, and what its settings can't be. */
export function wiringOf(graph: Graph): Wiring {
  const {nodes} = graph;
  return {
    refused: nodes.flatMap(from =>
      nodes.flatMap(to => {
        if (from.id === to.id) return [];
        const wire = {fromNodeId: from.id, toNodeId: to.id};
        const message = refusalOf(graph, wire);
        return message === null ? [] : [{...wire, message}];
      }),
    ),
    onlyIsIn: nodes
      .filter(
        n =>
          n.type === 'column_is' &&
          eventsBefore(graph, n.id).some(e => !MOVE_EVENTS.includes(e.type)),
      )
      .map(n => n.id),
  };
}
