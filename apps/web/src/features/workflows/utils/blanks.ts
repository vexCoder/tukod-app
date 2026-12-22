// What can be filled in (handover §6, The inspector): the blocks of an
// agent's instructions, each a whole text; the blanks of the task, which
// every text for an agent has; those of the events that lead to a node; and
// where the task goes after it.
import type {NodeTypeInfo, Workflow} from '@/lib/api';
import {infoOf} from './catalog';

/**
 * The blocks an agent's instructions can have, each read as it is when the
 * agent starts on a task: what tukod tells it, the project's details, its
 * rules, and the task (core's INSTRUCTION_BLOCKS).
 */
export const INSTRUCTION_BLOCKS = ['tukod', 'project', 'rules', 'task'];

/** What a new agent's instructions are: every block. */
export const NEW_AGENT_INSTRUCTIONS = INSTRUCTION_BLOCKS.map(
  name => `{${name}}`,
).join('\n\n');

/** The first line of a message with anything in it; `null` when it is blank. */
export function firstWords(text: string): string | null {
  return (
    text
      .split('\n')
      .map(line => line.trim())
      .find(line => line !== '') ?? null
  );
}

/** The blanks every text for an agent can fill in, from the task and the project. */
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
 * The blanks a node's text can have: the task's, then each event's before
 * it, once each.
 */
export function blanksFor(
  sendId: string,
  whole: Workflow,
  types: readonly NodeTypeInfo[],
): string[] {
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
  const agent =
    whole.agents.find(a => a.id === node?.config.agentId)?.name ?? 'its agent';
  if (after.length === 0) {
    return `Nothing is wired after this Send: the task stays where it is while ${agent} works.`;
  }
  return `The task goes on along its arrow to ${next}, while ${agent} works.`;
}
