// A Send's message, its blocks and its blanks (handover §6, The inspector):
// the blocks of context, each the whole current text; the blanks of the work
// item and its task, which every Send can fill in, then those of the events
// that lead to it; and where the item goes after the Send.
import type {NodeTypeInfo, Workflow} from '@/lib/api';
import {infoOf} from './catalog';

/**
 * The blocks a Send's message can carry, each filled with the whole current
 * text when the Send runs: the project, its rules, the task and the work
 * item (core's CONTEXT_BLANKS). Nothing else tells an agent about them.
 */
export const CONTEXT_BLANKS = ['project', 'rules', 'task', 'item'] as const;

/** The blocks a message carries, in the blocks' order. */
export function blocksIn(text: string): string[] {
  return CONTEXT_BLANKS.filter(block => text.includes(`{${block}}`));
}

/** A line that is only blocks, like `{project}`. */
const ONLY_BLOCKS = new RegExp(
  `^(\\s*\\{(${CONTEXT_BLANKS.join('|')})\\}\\s*)+$`,
);

/**
 * The first line of a message after the lines that are only its blocks;
 * `null` when it has nothing else.
 */
export function firstWords(text: string): string | null {
  for (const line of text.split('\n')) {
    if (line.trim() !== '' && !ONLY_BLOCKS.test(line)) return line.trim();
  }
  return null;
}

/**
 * The blanks a Send can always fill in, from the work item, its task and the
 * project, as the runner fills them (core's ITEM_BLANKS).
 */
export const ITEM_BLANKS = [
  'item.number',
  'item.title',
  'item.description',
  'item.slug',
  'task.key',
  'task.title',
  'task.type',
  'task.slug',
  'project.key',
  'project.name',
] as const;

/** The events whose chains reach the node, nearest first. */
export function eventsBefore(nodeId: string, whole: Workflow): string[] {
  const events: string[] = [];
  const seen = new Set<string>([nodeId]);
  const queue = [nodeId];
  while (queue.length > 0) {
    const at = queue.shift() as string;
    for (const wire of whole.wires.filter(w => w.toNodeId === at)) {
      if (seen.has(wire.fromNodeId)) continue;
      seen.add(wire.fromNodeId);
      const from = whole.nodes.find(n => n.id === wire.fromNodeId);
      if (!from) continue;
      if (from.kind === 'event') events.push(from.id);
      else queue.push(from.id);
    }
  }
  return events;
}

/** The blanks a Send can have: the work item's, then each event's before it, once each. */
export function blanksFor(
  sendId: string,
  whole: Workflow,
  types: readonly NodeTypeInfo[],
): string[] {
  const blanks: string[] = [...ITEM_BLANKS];
  for (const id of eventsBefore(sendId, whole)) {
    const event = whole.nodes.find(n => n.id === id);
    for (const blank of (event && infoOf(types, event.type)?.blanks) ?? []) {
      if (!blanks.includes(blank)) blanks.push(blank);
    }
  }
  return blanks;
}

/**
 * Where the work item goes after the Send, as its Then field says it: the
 * followed one by its number, or any item.
 */
export function thenOf(
  sendId: string,
  whole: Workflow,
  types: readonly NodeTypeInfo[],
  number: number | null,
): string {
  const after = whole.wires
    .filter(w => w.fromNodeId === sendId)
    .map(w => whole.nodes.find(n => n.id === w.toNodeId))
    .flatMap(n => (n ? [infoOf(types, n.type)?.label ?? n.type] : []));
  const send = whole.nodes.find(n => n.id === sendId);
  const agent =
    whole.agents.find(a => a.id === send?.config.agentId)?.name ?? 'its agent';
  const item = number === null ? 'the item' : `W${number}`;
  if (after.length === 0) {
    return `The item goes on along its arrow; nothing is wired after this Send, so ${item} waits here until ${agent} finishes.`;
  }
  return `The item goes on along its arrow to ${after.join(' and ')}, while ${agent} works.`;
}
