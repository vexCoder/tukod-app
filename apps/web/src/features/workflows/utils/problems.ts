// What the Problems panel says (handover §6, Problems): how each problem
// the API found reads, and what was checked and is fine.
// Valid means an event's chain that has an agent told something, and an
// agent picked on every node that needs one.
import type {Workflow, WorkflowNode, WorkflowProblem} from '@/lib/api';
import {textsIn} from './summary';

/** How a problem reads: its card's title and why, and the tag over its node. */
export interface ProblemWords {
  title: string;
  why: string;
  tag: string;
}

/**
 * A problem in the design's words where it has its own: a Reset with no
 * agent says what to pick, and its node's tag says to pick one; the tag of a
 * node whose event can't have it leaves its name out.
 * Others read as the API says them.
 */
export function wordsOf(
  problem: WorkflowProblem,
  node: Pick<WorkflowNode, 'type'> | undefined,
): ProblemWords {
  if (node?.type === 'clear_session' && /has no agent/.test(problem.message)) {
    return {
      title: problem.message,
      why: 'Pick the agent whose conversation it ends, or remove the node.',
      tag: 'Pick an agent',
    };
  }
  // One in a chain whose event it can't follow says only what it needs.
  const [, need] = / needs (an? .+)\.$/.exec(problem.message) ?? [];
  return {
    title: problem.message,
    why: problem.fix,
    tag: need === undefined ? problem.message : `Needs ${need}`,
  };
}

/** How many problems stop the workflow working: its errors. */
export function errorCount(problems: readonly WorkflowProblem[]): number {
  return problems.filter(p => p.level === 'error').length;
}

/** The nodes an event's chain reaches, On before move's apart: it only checks. */
function reached(whole: Workflow): Set<string> {
  const seen = new Set<string>();
  const queue = whole.nodes
    .filter(n => n.kind === 'event' && n.type !== 'before_task_moved')
    .map(n => n.id);
  while (queue.length > 0) {
    const at = queue.shift() as string;
    for (const wire of whole.wires.filter(w => w.fromNodeId === at)) {
      if (seen.has(wire.toNodeId)) continue;
      seen.add(wire.toNodeId);
      queue.push(wire.toNodeId);
    }
  }
  return seen;
}

/** What makes a workflow valid, each with whether this one has it. */
export function checksOf(whole: Workflow): Array<{text: string; ok: boolean}> {
  const hit = reached(whole);
  return [
    {
      text: 'An agent that an event’s chain tells something',
      ok: whole.nodes.some(n => n.type === 'send' && hit.has(n.id)),
    },
    {
      text: 'An agent picked on every node that needs one',
      ok: whole.nodes.every(n => {
        const has = (id: unknown) => whole.agents.some(a => a.id === id);
        if (n.type === 'agent_is') {
          return textsIn(n.config, 'agentIds').some(has);
        }
        return ['send', 'clear_session'].includes(n.type)
          ? has(n.config.agentId)
          : true;
      }),
    },
  ];
}

/** What was checked and is fine. */
export function fineOf(whole: Workflow): string[] {
  return checksOf(whole)
    .filter(c => c.ok)
    .map(c => c.text);
}
