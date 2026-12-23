// The workflow's graph as the canvas draws it (handover §6): its nodes, each
// marked by what is wrong with it; its wires; and for the node picked, the
// dashed lines from a Send to the events its agent's turns fire, so a loop
// shows without an arrow drawn back.
import type {NodeKind, NodeMark, NodeTagProps} from '@tukod/ui';
import type {Edge, Node} from '@xyflow/react';
import {CircleX, TriangleAlert} from 'lucide-react';
import type {
  NodeTypeInfo,
  RefusedWire,
  Workflow,
  WorkflowNode,
  WorkflowProblem,
} from '@/lib/api';
import {labelOf} from './catalog';
import {wordsOf} from './problems';
import {plainOf, type Segment, summaryOf, textIn} from './summary';
import {switchOf, type Way, waysOf} from './ways';

/** What a node shows on the canvas. */
export interface NodeData extends Record<string, unknown> {
  node: WorkflowNode;
  kind: NodeKind;
  name: string;
  /** Its name and line, read out. */
  label: string;
  line: Segment[];
  ways: Way[];
  mark?: NodeMark;
  tag?: NodeTagProps;
  /** The wire being pulled can't go to it. */
  faded?: boolean;
}

export type GraphNode = Node<NodeData, 'graph'>;

export interface WireData extends Record<string, unknown> {
  /** Just made: it draws itself in. */
  fresh?: boolean;
  /** It can't work, made before the API refused such: red. */
  wrong?: boolean;
}

/** A wire being pulled: from this node, over that one if any. */
export interface Pull {
  from: string;
  over: string | null;
}

export type WireEdge = Edge<WireData, 'wire'>;

export type FiresEdge = Edge<Record<string, never>, 'fires'>;

/** The events a named agent's turns fire. */
const SESSION_EVENTS = ['session_finished', 'session_stuck', 'question_asked'];

/** The worst problem with each node: an error before a warning. */
export function problemsByNode(
  problems: readonly WorkflowProblem[],
): Map<string, WorkflowProblem> {
  const byNode = new Map<string, WorkflowProblem>();
  for (const problem of problems) {
    if (problem.nodeId === undefined) continue;
    const had = byNode.get(problem.nodeId);
    if (!had || (had.level === 'warning' && problem.level === 'error')) {
      byNode.set(problem.nodeId, problem);
    }
  }
  return byNode;
}

/** What a node is marked as, and the tag over it: what is wrong with it. */
function markOf(
  node: WorkflowNode,
  problem: WorkflowProblem | undefined,
): {mark?: NodeMark; tag?: NodeTagProps} {
  if (!problem) return {};
  const {tag} = wordsOf(problem, node);
  return problem.level === 'error'
    ? {mark: 'problem', tag: {icon: CircleX, text: tag, tone: 'failed'}}
    : {
        mark: 'warning',
        tag: {icon: TriangleAlert, text: tag, tone: 'needs-you'},
      };
}

/**
 * The nodes as the canvas draws them, where they were left. What the canvas
 * measured of each, and where one being dragged is now, stay from the ones
 * drawn before.
 */
export function nodesFrom(
  whole: Workflow,
  types: readonly NodeTypeInfo[],
  problems: readonly WorkflowProblem[],
  drawn: readonly GraphNode[] = [],
): GraphNode[] {
  const faults = problemsByNode(problems);
  return whole.nodes.map(node => {
    const name = labelOf(node, types);
    const line = summaryOf(node, whole, types);
    const ways = waysOf(node, whole, types);
    const choices = switchOf(node, whole.columns)
      ? ways.flatMap(w => (w.rest ? [] : (w.label ?? [])))
      : [];
    // A check's name is a question already.
    const label = `${name}${name.endsWith('?') ? '' : ':'} ${plainOf(line)}${choices.length > 0 ? `: ${choices.join(', ')}` : ''}`;
    const before = drawn.find(n => n.id === node.id);
    const {mark, tag} = markOf(node, faults.get(node.id));
    const drawnNode: GraphNode = {
      id: node.id,
      type: 'graph',
      position: before?.dragging ? before.position : {x: node.x, y: node.y},
      ariaLabel: label,
      data: {
        node,
        kind: node.kind,
        name,
        label,
        line,
        ways,
        ...(mark && {mark}),
        ...(tag && {tag}),
      },
    };
    if (before?.measured) drawnNode.measured = before.measured;
    if (before?.dragging) drawnNode.dragging = true;
    return drawnNode;
  });
}

/** Why the API would refuse a wire between the two; undefined when it wouldn't. */
export function whyNot(
  refused: readonly RefusedWire[],
  from: string,
  to: string | null,
): string | undefined {
  return refused.find(r => r.fromNodeId === from && r.toNodeId === to)?.message;
}

/**
 * The nodes while a wire is pulled: the ones it can't go to faded, and the
 * one of them it is over red, saying why.
 */
export function withPull(
  nodes: readonly GraphNode[],
  refused: readonly RefusedWire[],
  pull: Pull | null,
): GraphNode[] {
  return nodes.map(node => {
    const why = pull && whyNot(refused, pull.from, node.id);
    if (!why) return node;
    const look: Partial<NodeData> =
      node.id === pull.over
        ? {mark: 'problem', tag: {icon: CircleX, text: why, tone: 'failed'}}
        : {faded: true};
    return {...node, data: {...node.data, ...look}};
  });
}

/** The wires, each from its way out into its node's way in. */
export function wiresFrom(
  whole: Workflow,
  refused: readonly RefusedWire[] = [],
): WireEdge[] {
  return whole.wires.map(wire => ({
    id: wire.id,
    type: 'wire',
    source: wire.fromNodeId,
    sourceHandle: wire.fromPort,
    target: wire.toNodeId,
    targetHandle: 'in',
    ariaLabel: 'Wire',
    data: whyNot(refused, wire.fromNodeId, wire.toNodeId) ? {wrong: true} : {},
  }));
}

/**
 * The dashed lines of the node picked: from a Send to every event its
 * agent's turns fire (finished, failed, or a question asked, for any agent
 * or that one), or to such an event from every Send that sets it off.
 */
export function firesFrom(whole: Workflow, picked: string | null): FiresEdge[] {
  const lines: FiresEdge[] = [];
  for (const send of whole.nodes) {
    const agentId = textIn(send.config, 'agentId');
    if (send.type !== 'send' || agentId === null) continue;
    const fired = whole.nodes.filter(n => {
      if (!SESSION_EVENTS.includes(n.type)) return false;
      const only = textIn(n.config, 'agentId');
      return only === null || only === agentId;
    });
    for (const event of fired) {
      if (send.id !== picked && event.id !== picked) continue;
      lines.push({
        id: `fires:${send.id}:${event.id}`,
        type: 'fires',
        source: send.id,
        sourceHandle: 'out',
        target: event.id,
        targetHandle: 'drop',
        selectable: false,
        focusable: false,
        deletable: false,
        data: {},
      });
    }
  }
  return lines;
}
