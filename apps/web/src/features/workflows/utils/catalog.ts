// The kinds of node a workflow can have, as the editor shows them: each
// type's icon, and the palette's groups. What each type is (its label, kind,
// ways out and defaults) comes from the API's catalog, workflows.nodeTypes.
import type {NodeKind, PaletteGroup} from '@tukod/ui';
import {
  ArrowRightLeft,
  Ban,
  Eraser,
  Flag,
  type LucideIcon,
  Play,
  Send,
  Split,
  Zap,
} from 'lucide-react';
import type {NodeTypeInfo, WorkflowNode} from '@/lib/api';

/** The kinds in the palette's order, each with its name and what it does. */
export const KINDS: ReadonlyArray<{
  kind: NodeKind;
  name: string;
  note: string;
}> = [
  {kind: 'event', name: 'Events', note: 'start a run, send out the item'},
  {
    kind: 'condition',
    name: 'Conditions',
    note: 'item in, out on true or false',
  },
  {kind: 'action', name: 'Actions', note: 'tell an agent, move, refuse, clear'},
];

const ACTION_ICONS: Record<string, LucideIcon> = {
  send: Send,
  move: ArrowRightLeft,
  refuse: Ban,
  clear_session: Eraser,
};

/**
 * A node's icon (handover §6): Start play, End flag, every other event zap;
 * conditions split; Send send, Move arrow-right-left, Refuse ban, Clear
 * session eraser.
 */
export function iconOf(type: string, kind: NodeKind): LucideIcon {
  if (type === 'start') return Play;
  if (type === 'end') return Flag;
  if (kind === 'event') return Zap;
  if (kind === 'condition') return Split;
  return ACTION_ICONS[type] ?? Send;
}

/** The catalog's entry for a type, if it has one. */
export function infoOf(
  types: readonly NodeTypeInfo[],
  type: string,
): NodeTypeInfo | undefined {
  return types.find(t => t.type === type);
}

/** What the inspector says a type does, where the design words it its own way. */
const DESCRIPTIONS: Record<string, string> = {
  clear_session:
    "Ends an agent's conversation, so the next Send to it starts a new one. What it said stays in the item's activity.",
};

/** What a node does, under its name in the inspector: the design's words, else the catalog's. */
export function descriptionOf(
  types: readonly NodeTypeInfo[],
  type: string,
): string {
  return DESCRIPTIONS[type] ?? infoOf(types, type)?.description ?? '';
}

/** A node's name in the editor, like `On item moved`: its type's label. */
export function labelOf(
  node: Pick<WorkflowNode, 'type'>,
  types: readonly NodeTypeInfo[],
): string {
  return infoOf(types, node.type)?.label ?? node.type;
}

/**
 * The nodes the palette offers, kind by kind in the catalog's order. Start
 * and End aren't among them: each is always on the canvas, once.
 */
export function paletteOf(types: readonly NodeTypeInfo[]): PaletteGroup[] {
  return KINDS.map(({kind, name, note}) => ({
    kind,
    name,
    note,
    nodes: types
      .filter(t => t.kind === kind && !t.fixed)
      .map(t => ({type: t.type, label: t.label, icon: iconOf(t.type, t.kind)})),
  })).filter(group => group.nodes.length > 0);
}
