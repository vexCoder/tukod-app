// The workflow's graph as the canvas draws it (handover §6): its nodes, each
// marked by what is going on with it; its wires, lit along a followed work
// item's path; and the dashed lines from each Send to the events its agent's
// turns fire, so loops show without an arrow drawn back.
import type {NodeKind, NodeMark, NodeTagProps} from '@tukod/ui';
import type {Edge, Node} from '@xyflow/react';
import {CircleX, LoaderCircle, TriangleAlert} from 'lucide-react';
import type {
  NodePort,
  NodeTypeInfo,
  Workflow,
  WorkflowNode,
  WorkflowProblem,
} from '@/lib/api';
import {infoOf, labelOf} from './catalog';
import {wordsOf} from './problems';
import {columnName, plainOf, type Segment, summaryOf, textIn} from './summary';

/** A followed work item's run, as the canvas lights it up. */
export interface Follow {
  /** Its number, like 2 for W2. */
  number: number;
  /** The nodes its runs passed. */
  nodes: ReadonlySet<string>;
  /** The wires its runs went along. */
  wires: ReadonlySet<string>;
  /** Where it is now. */
  here: string | null;
  /** What the tag over where it is says, like `W2 is here · Build is working`. */
  hereText: string;
  /** The Send its loop was stopped at, held until the person says. */
  stopped: string | null;
  /** How many rounds the stopped loop went. */
  rounds: number;
}

/** What a node shows on the canvas. */
export interface NodeData extends Record<string, unknown> {
  node: WorkflowNode;
  kind: NodeKind;
  name: string;
  /** Its name and line, read out. */
  label: string;
  line: Segment[];
  ways: NodePort[];
  locked: boolean;
  mark?: NodeMark;
  faded: boolean;
  tag?: NodeTagProps;
}

export type GraphNode = Node<NodeData, 'graph'>;

export interface WireData extends Record<string, unknown> {
  /** On a followed item's path. */
  lit: boolean;
}

export type WireEdge = Edge<WireData, 'wire'>;

/** How a fires line looks: quiet, on a followed path, or a loop at its limit. */
export type FiresTone = 'quiet' | 'lit' | 'limit';

export interface FiresData extends Record<string, unknown> {
  tone: FiresTone;
  /** Beside it, like `fires again · stops and asks after 5 rounds`. */
  label?: string;
}

export type FiresEdge = Edge<FiresData, 'fires'>;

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

/** What a node is marked as, and the tag over it: a stop, where the item is, a problem, or its path. */
function markOf(
  node: WorkflowNode,
  problem: WorkflowProblem | undefined,
  follow: Follow | null,
): {mark?: NodeMark; tag?: NodeTagProps} {
  const id = node.id;
  if (follow?.stopped === id) {
    return {
      mark: 'stopped',
      tag: {
        icon: TriangleAlert,
        text: `Stopped after ${follow.rounds} rounds`,
        tone: 'needs-you',
      },
    };
  }
  if (follow?.here === id) {
    return {
      mark: 'here',
      tag: {
        icon: LoaderCircle,
        text: follow.hereText,
        tone: 'working',
        spin: true,
      },
    };
  }
  if (problem) {
    const {tag} = wordsOf(problem, node);
    return problem.level === 'error'
      ? {mark: 'problem', tag: {icon: CircleX, text: tag, tone: 'failed'}}
      : {
          mark: 'warning',
          tag: {icon: TriangleAlert, text: tag, tone: 'needs-you'},
        };
  }
  if (follow?.nodes.has(id)) return {mark: 'path'};
  return {};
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
  follow: Follow | null,
  drawn: readonly GraphNode[] = [],
): GraphNode[] {
  const faults = problemsByNode(problems);
  return whole.nodes.map(node => {
    const info = infoOf(types, node.type);
    const name = labelOf(node, types);
    const line = summaryOf(node, whole, types);
    const before = drawn.find(n => n.id === node.id);
    const {mark, tag} = markOf(node, faults.get(node.id), follow);
    const onPath =
      follow === null ||
      follow.nodes.has(node.id) ||
      follow.here === node.id ||
      follow.stopped === node.id;
    const drawnNode: GraphNode = {
      id: node.id,
      type: 'graph',
      position: before?.dragging ? before.position : {x: node.x, y: node.y},
      ariaLabel: `${name}: ${plainOf(line)}`,
      deletable: !(info?.fixed ?? false),
      data: {
        node,
        kind: node.kind,
        name,
        label: `${name}: ${plainOf(line)}`,
        line,
        ways: [...(info?.ports ?? [])],
        locked: info?.fixed ?? false,
        ...(mark && {mark}),
        ...(tag && {tag}),
        faded: !onPath,
      },
    };
    if (before?.measured) drawnNode.measured = before.measured;
    if (before?.dragging) drawnNode.dragging = true;
    return drawnNode;
  });
}

/** The wires, each from its way out into its node's way in; lit along a followed path. */
export function wiresFrom(whole: Workflow, follow: Follow | null): WireEdge[] {
  return whole.wires.map(wire => ({
    id: wire.id,
    type: 'wire',
    source: wire.fromNodeId,
    sourceHandle: wire.fromPort,
    target: wire.toNodeId,
    targetHandle: 'in',
    ariaLabel: 'Wire',
    data: {lit: follow?.wires.has(wire.id) ?? false},
  }));
}

/**
 * The dashed lines from each Send to every event its agent's turns fire (a
 * session finished, stuck, or a question asked, for any agent or that one),
 * and, on a followed path, from a Move to the On item moved it set off.
 */
export function firesFrom(whole: Workflow, follow: Follow | null): FiresEdge[] {
  const lines: FiresEdge[] = [];
  const passed = (id: string) => follow?.nodes.has(id) ?? false;
  for (const send of whole.nodes.filter(n => n.type === 'send')) {
    const agentId = textIn(send.config, 'agentId');
    if (agentId === null) continue;
    const fired = whole.nodes.filter(n => {
      if (!SESSION_EVENTS.includes(n.type)) return false;
      const only = textIn(n.config, 'agentId');
      return only === null || only === agentId;
    });
    for (const event of fired) {
      const limit = follow?.stopped === send.id;
      const lit = passed(send.id) && passed(event.id);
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
        data: limit
          ? {
              tone: 'limit',
              label: `fires again · stops and asks after ${follow?.rounds ?? 5} rounds`,
            }
          : {tone: lit ? 'lit' : 'quiet'},
      });
    }
  }
  if (follow) {
    for (const move of whole.nodes.filter(
      n => n.type === 'move' && passed(n.id),
    )) {
      const to = columnName(whole, textIn(move.config, 'columnId'));
      for (const event of whole.nodes.filter(
        n => n.type === 'item_moved' && passed(n.id),
      )) {
        lines.push({
          id: `fires:${move.id}:${event.id}`,
          type: 'fires',
          source: move.id,
          sourceHandle: 'out',
          target: event.id,
          targetHandle: 'drop',
          selectable: false,
          focusable: false,
          deletable: false,
          data: {
            tone: 'lit',
            ...(to !== null && {label: `fires: moved to ${to}`}),
          },
        });
      }
    }
  }
  return lines;
}
