// A Send's message, its blocks and its blanks (handover §6, The inspector):
// the blocks of context, each the whole current text; the blanks of the task,
// which every Send can fill in, and of the work item, which only Do work
// items can, then those of the events that lead to it; and where the task
// goes after it.
import type {NodeTypeInfo, Workflow, WorkflowNode} from '@/lib/api';
import {infoOf} from './catalog';

/**
 * The blocks a Send's message can carry, each filled with the whole current
 * text when the Send runs: the project, its rules, the task and the work
 * item (core's CONTEXT_BLANKS). Nothing else tells an agent about them.
 */
export const CONTEXT_BLANKS = ['project', 'rules', 'task', 'item'] as const;

/** The blocks a node's message can carry: {item} only where there is one, in Do work items. */
export function blocksFor(node: Pick<WorkflowNode, 'type'>): string[] {
  return CONTEXT_BLANKS.filter(
    block => block !== 'item' || node.type === 'do_work_items',
  );
}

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

/** The blanks of the work item being done, as the runner fills them. */
export const ITEM_BLANKS = [
  'item.number',
  'item.title',
  'item.description',
  'item.slug',
] as const;

/** The blanks every message can fill in, from the task and the project. */
export const TASK_BLANKS = [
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

/**
 * The blanks a node's message can have: the work item's for Do work items,
 * whose message is said once for each; the task's; then, for a Send, each
 * event's before it, once each.
 */
export function blanksFor(
  sendId: string,
  whole: Workflow,
  types: readonly NodeTypeInfo[],
): string[] {
  if (whole.nodes.find(n => n.id === sendId)?.type === 'do_work_items') {
    return [...ITEM_BLANKS, ...TASK_BLANKS];
  }
  const blanks: string[] = [...TASK_BLANKS];
  for (const id of eventsBefore(sendId, whole)) {
    const event = whole.nodes.find(n => n.id === id);
    for (const blank of (event && infoOf(types, event.type)?.blanks) ?? []) {
      if (!blanks.includes(blank)) blanks.push(blank);
    }
  }
  return blanks;
}

/** Where the task goes after the node, as its Then field says it. */
export function thenOf(
  sendId: string,
  whole: Workflow,
  types: readonly NodeTypeInfo[],
): string {
  const after = whole.wires
    .filter(w => w.fromNodeId === sendId)
    .map(w => whole.nodes.find(n => n.id === w.toNodeId))
    .flatMap(n => (n ? [infoOf(types, n.type)?.label ?? n.type] : []));
  const next = after.join(' and ');
  const node = whole.nodes.find(n => n.id === sendId);
  if (node?.type === 'do_work_items') {
    return after.length === 0
      ? 'Nothing is wired after it: once its work items are done, the task stays where it is.'
      : `Once all its work items are done, the task goes on along its arrow to ${next}.`;
  }
  const agent =
    node?.config.to === 'column'
      ? "the column's agent"
      : (whole.agents.find(a => a.id === node?.config.agentId)?.name ??
        'its agent');
  if (after.length === 0) {
    return `Nothing is wired after this Send: the task stays where it is while ${agent} works.`;
  }
  return `The task goes on along its arrow to ${next}, while ${agent} works.`;
}
