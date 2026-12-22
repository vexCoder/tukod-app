// The workflow's graph as the canvas draws it (handover §6): its nodes, each
// marked by what is wrong with it; its wires; and the dashed lines from each
// Send and Do work items to the events its agent's turns fire, so loops show without an arrow
// drawn back.
import type {NodeKind, NodeMark, NodeTagProps} from '@tukod/ui';
import type {Edge, Node} from '@xyflow/react';
import {CircleX, TriangleAlert} from 'lucide-react';
import type {
  NodePort,
  NodeTypeInfo,
  Workflow,
  WorkflowNode,
  WorkflowProblem,
} from '@/lib/api';
import {infoOf, labelOf} from './catalog';
import {wordsOf} from './problems';
import {plainOf, type Segment, summaryOf, textIn} from './summary';

/** What a node shows on the canvas. */
export interface NodeData extends Record<string, unknown> {
  node: WorkflowNode;
  kind: NodeKind;
  name: string;
  /** Its name and line, read out. */
  label: string;
  line: Segment[];
  ways: NodePort[];
  mark?: NodeMark;
  tag?: NodeTagProps;
}

export type GraphNode = Node<NodeData, 'graph'>;

export interface WireData extends Record<string, unknown> {
  /** Just made: it draws itself in. */
  fresh?: boolean;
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
    const info = infoOf(types, node.type);
    const name = labelOf(node, types);
    const line = summaryOf(node, whole, types);
    const before = drawn.find(n => n.id === node.id);
    const {mark, tag} = markOf(node, faults.get(node.id));
    const drawnNode: GraphNode = {
      id: node.id,
      type: 'graph',
      position: before?.dragging ? before.position : {x: node.x, y: node.y},
      ariaLabel: `${name}: ${plainOf(line)}`,
      data: {
        node,
        kind: node.kind,
        name,
        label: `${name}: ${plainOf(line)}`,
        line,
        ways: [...(info?.ports ?? [])],
        ...(mark && {mark}),
        ...(tag && {tag}),
      },
    };
    if (before?.measured) drawnNode.measured = before.measured;
    if (before?.dragging) drawnNode.dragging = true;
    return drawnNode;
  });
}

/** The wires, each from its way out into its node's way in. */
export function wiresFrom(whole: Workflow): WireEdge[] {
  return whole.wires.map(wire => ({
    id: wire.id,
    type: 'wire',
    source: wire.fromNodeId,
    sourceHandle: wire.fromPort,
    target: wire.toNodeId,
    targetHandle: 'in',
    ariaLabel: 'Wire',
    data: {},
  }));
}

/** The agents a node tells something: the one picked, or for a Send to the column's agent, every column's. */
function toldBy(node: WorkflowNode, whole: Workflow): string[] {
  if (node.type !== 'send' && node.type !== 'do_work_items') return [];
  if (node.type === 'send' && node.config.to === 'column') {
    return whole.columns.flatMap(c => c.agentId ?? []);
  }
  const agentId = textIn(node.config, 'agentId');
  return agentId === null ? [] : [agentId];
}

/**
 * The dashed lines from each Send and Do work items to every event its
 * agent's turns fire: stuck, or a question asked, for any agent or that
 * one; and finished, for a Send, as Do work items goes on by itself.
 */
export function firesFrom(whole: Workflow): FiresEdge[] {
  const lines: FiresEdge[] = [];
  for (const send of whole.nodes) {
    const agentIds = toldBy(send, whole);
    if (agentIds.length === 0) continue;
    const fired = whole.nodes.filter(n => {
      if (!SESSION_EVENTS.includes(n.type)) return false;
      if (send.type === 'do_work_items' && n.type === 'session_finished') {
        return false;
      }
      const only = textIn(n.config, 'agentId');
      return only === null || agentIds.includes(only);
    });
    for (const event of fired) {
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
