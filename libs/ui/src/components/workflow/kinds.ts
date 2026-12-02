// The three kinds of node a workflow's graph has, and the colour each is
// drawn in (handover §6): events teal, conditions blue, actions purple.

/** What a node is: an event, a condition or an action. */
export type NodeKind = 'event' | 'condition' | 'action';

/** The kinds, in the palette's order. */
export const NODE_KINDS: readonly NodeKind[] = ['event', 'condition', 'action'];

// Whole class names, so Tailwind finds them.

/** An icon or a word in the kind's colour. */
export const KIND_TEXT: Record<NodeKind, string> = {
  event: 'text-hue-teal',
  condition: 'text-hue-blue',
  action: 'text-hue-purple',
};

/** A stripe or a square filled with the kind's colour. */
export const KIND_FILL: Record<NodeKind, string> = {
  event: 'bg-hue-teal',
  condition: 'bg-hue-blue',
  action: 'bg-hue-purple',
};
