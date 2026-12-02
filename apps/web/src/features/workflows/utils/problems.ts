// What the Problems panel says (handover §6, Problems): where each problem
// the API found is fixed, how it reads, and what was checked and is fine.
// Valid means Start and End, a column new items land in, a done column, a
// Send that an event's chain reaches, and an agent picked on every Send and
// every Clear session.
import type {Workflow, WorkflowNode, WorkflowProblem} from '@/lib/api';

/** Where a problem is fixed: on the canvas at its node, in the Columns tab, or nowhere in particular. */
export type FixPlace = 'canvas' | 'columns' | null;

export function fixPlaceOf(problem: WorkflowProblem): FixPlace {
  if (problem.nodeId !== undefined) return 'canvas';
  if (/column/i.test(problem.message)) return 'columns';
  return null;
}

/** How a problem reads: its card's title and why, and the tag over its node. */
export interface ProblemWords {
  title: string;
  why: string;
  tag: string;
}

/**
 * A problem in the design's words where it has its own: a Clear session
 * with no agent says what to pick, and its node's tag says to pick one.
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
  return {title: problem.message, why: problem.fix, tag: problem.message};
}

/** How many problems stop the workflow working: its errors. */
export function errorCount(problems: readonly WorkflowProblem[]): number {
  return problems.filter(p => p.level === 'error').length;
}

/** The nodes an event's chain reaches, Before item moved's apart: it only checks. */
function reached(whole: Workflow): Set<string> {
  const seen = new Set<string>();
  const queue = whole.nodes
    .filter(n => n.kind === 'event' && n.type !== 'before_item_moved')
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
  const has = (type: string) => whole.nodes.some(n => n.type === type);
  const hit = reached(whole);
  return [
    {text: 'Start and End are on the canvas', ok: has('start') && has('end')},
    {
      text: 'A column new items land in',
      ok: whole.columns.some(c => c.category === 'unstarted'),
    },
    {text: 'A done column', ok: whole.columns.some(c => c.category === 'done')},
    {
      text: 'A Send that an event’s chain reaches',
      ok: whole.nodes.some(n => n.type === 'send' && hit.has(n.id)),
    },
    {
      text: 'An agent picked on every Send and every Clear session',
      ok: whole.nodes
        .filter(n => n.type === 'send' || n.type === 'clear_session')
        .every(n => whole.agents.some(a => a.id === n.config.agentId)),
    },
  ];
}

/** What was checked and is fine. */
export function fineOf(whole: Workflow): string[] {
  return checksOf(whole)
    .filter(c => c.ok)
    .map(c => c.text);
}
