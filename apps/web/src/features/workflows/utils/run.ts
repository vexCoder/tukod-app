// A followed work item's run, read from what was logged for it (handover §6,
// Following an item): each `workflow_ran` event says which nodes one event's
// chain went through, in order; a Send's prompt names the node it came from;
// and a loop the workflow stopped is held on the item until the person says.
import type {LoopRound, RunStep} from '@tukod/ui';
import type {
  BoardWorkItem,
  NodeTypeInfo,
  Workflow,
  WorkItemEvent,
} from '@/lib/api';
import type {Follow} from './graph';
import {agentName, stepName, textIn} from './summary';

/** One event's chain, as it went for the work item. */
export interface Run {
  at: Date;
  /** The event, like `item_moved`. */
  event: string;
  /** The nodes it went through, in the order they ran. */
  nodes: string[];
}

/** The events a named agent's turn ending fires. */
const FINISHED = 'session_finished';

/** How many rounds a loop goes before the workflow stops it, unless the log says. */
export const LOOP_LIMIT = 5;

/** The chains that ran for the work item, oldest first. */
export function runsOf(events: readonly WorkItemEvent[]): Run[] {
  return events.flatMap(e => {
    if (e.type !== 'workflow_ran') return [];
    const data = e.data as {event?: unknown; nodes?: unknown} | null;
    if (!data || !Array.isArray(data.nodes)) return [];
    return [
      {
        at: new Date(e.createdAt),
        event: typeof data.event === 'string' ? data.event : '',
        nodes: data.nodes.filter((n): n is string => typeof n === 'string'),
      },
    ];
  });
}

/**
 * The chains in the order they happened. A Move's On item moved runs inside
 * the chain that moved it, and is logged before it: each run of such chains
 * is put the other way round, the chain that moved first.
 */
export function inOrder(runs: readonly Run[], whole: Workflow): Run[] {
  const moves = (run: Run) =>
    run.nodes.some(id => whole.nodes.find(n => n.id === id)?.type === 'move');
  const ordered: Run[] = [];
  let block: Run[] = [];
  for (const run of runs) {
    const last = block.at(-1);
    if (last && last.event === 'item_moved' && moves(run)) {
      block.push(run);
      continue;
    }
    ordered.push(...block.reverse());
    block = [run];
  }
  ordered.push(...block.reverse());
  return ordered;
}

/** The node a prompt was sent from, if the workflow sent it. */
function sentFrom(event: WorkItemEvent): string | null {
  if (event.type !== 'prompt') return null;
  const source = (event.data as {source?: {nodeId?: unknown}} | null)?.source;
  return typeof source?.nodeId === 'string' ? source.nodeId : null;
}

/** The first line of a prompt's text. */
function firstLine(event: WorkItemEvent): string {
  const text = (event.data as {text?: unknown} | null)?.text;
  return typeof text === 'string' ? (text.trim().split('\n')[0] ?? '') : '';
}

/**
 * Where the work item is now: the Send its stopped loop is held at; the
 * Send that last told one of its working agents something; or, while none
 * works, the last node its last chain reached.
 */
function hereOf(
  item: BoardWorkItem,
  events: readonly WorkItemEvent[],
  runs: readonly Run[],
  whole: Workflow,
): string | null {
  if (item.held) return item.held.nodeId;
  const exists = (id: string | null): id is string =>
    id !== null && whole.nodes.some(n => n.id === id);
  const busy = item.sessions.some(
    s => s.status !== 'idle' || s.queued.length > 0,
  );
  if (busy) {
    const sent = events.map(sentFrom).filter(exists).at(-1);
    if (sent) return sent;
  }
  const last = runs
    .at(-1)
    ?.nodes.filter(id => exists(id))
    .at(-1);
  return last ?? null;
}

/** What the tag over where it is says: `W2 is here · Build is working`. */
function hereTextOf(
  item: BoardWorkItem,
  here: string | null,
  whole: Workflow,
): string {
  const base = `W${item.number} is here`;
  const node = whole.nodes.find(n => n.id === here);
  if (node?.type !== 'send') return base;
  const agentId = textIn(node.config, 'agentId');
  const name = agentName(whole, agentId);
  const session = item.sessions.find(s => s.agentId === agentId);
  if (name === null || !session) return base;
  if (session.status === 'working') return `${base} · ${name} is working`;
  if (session.status === 'waiting')
    return `${base} · ${name} is waiting on you`;
  return base;
}

/** How many rounds the stopped loop went: as its stop was logged, or the limit. */
function roundsTaken(events: readonly WorkItemEvent[]): number {
  const stop = events.findLast(e => e.type === 'loop_stopped');
  const rounds = (stop?.data as {rounds?: unknown} | null)?.rounds;
  return typeof rounds === 'number' && rounds > 0 ? rounds : LOOP_LIMIT;
}

/** The followed work item's run, as the canvas lights it up. */
export function followOf(
  item: BoardWorkItem,
  events: readonly WorkItemEvent[],
  whole: Workflow,
): Follow {
  const runs = inOrder(runsOf(events), whole);
  const nodes = new Set(runs.flatMap(r => r.nodes));
  const wires = new Set(
    whole.wires
      .filter(w =>
        runs.some(r => {
          const from = r.nodes.indexOf(w.fromNodeId);
          return from !== -1 && r.nodes.indexOf(w.toNodeId) > from;
        }),
      )
      .map(w => w.id),
  );
  const here = hereOf(item, events, runs, whole);
  return {
    number: item.number,
    nodes,
    wires,
    here,
    hereText: hereTextOf(item, here, whole),
    stopped: item.held?.nodeId ?? null,
    rounds: roundsTaken(events),
  };
}

/** A time as the run panel shows it: `14:02`. */
function clock(at: Date): string {
  return `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
}

/** How many of its latest steps the run panel shows. */
const STEPS_SHOWN = 14;

/** The steps the run took, each node of each chain, then where it is now. */
export function stepsOf(
  runs: readonly Run[],
  follow: Follow,
  whole: Workflow,
  types: readonly NodeTypeInfo[],
): RunStep[] {
  const steps: RunStep[] = inOrder(runs, whole).flatMap(run =>
    run.nodes.flatMap(id => {
      const node = whole.nodes.find(n => n.id === id);
      if (!node) return [];
      return [
        {
          time: clock(run.at),
          kind: node.kind,
          name: stepName(node, whole, types),
        },
      ];
    }),
  );
  const here = whole.nodes.find(n => n.id === follow.here);
  if (here) {
    const detail =
      follow.stopped === here.id
        ? `held after ${follow.rounds} rounds`
        : follow.hereText.split(' · ')[1];
    steps.push({
      time: 'now',
      kind: 'now',
      name: stepName(here, whole, types),
      ...(detail && {detail}),
    });
  }
  return steps.slice(-STEPS_SHOWN);
}

/** The rounds of the loop stopped at a Send: each time it sent, the last ones. */
export function roundsOf(
  events: readonly WorkItemEvent[],
  nodeId: string,
  rounds: number,
): LoopRound[] {
  return events
    .filter(e => sentFrom(e) === nodeId)
    .slice(-rounds)
    .map((e, at) => ({
      label: `round ${at + 1}`,
      text: `${e.author} was sent: ${firstLine(e)}`,
    }));
}

/**
 * What comes next for an item waiting on a Send's agent: `Next: when Build
 * finishes, On session finished → Column is: In progress → Move → Done.`
 */
export function nextOf(
  follow: Follow,
  whole: Workflow,
  types: readonly NodeTypeInfo[],
): string | null {
  if (follow.stopped !== null) return null;
  const send = whole.nodes.find(n => n.id === follow.here && n.type === 'send');
  if (!send) return null;
  const agentId = textIn(send.config, 'agentId');
  const name = agentName(whole, agentId);
  if (name === null) return null;
  const event = whole.nodes.find(
    n =>
      n.type === FINISHED &&
      (textIn(n.config, 'agentId') === null ||
        textIn(n.config, 'agentId') === agentId),
  );
  if (!event)
    return `Nothing listens for ${name} finishing, so the run ends when it does.`;
  const chain = [stepName(event, whole, types)];
  const seen = new Set([event.id]);
  let at = event;
  for (let hops = 0; hops < 5; hops += 1) {
    const out = whole.wires.filter(w => w.fromNodeId === at.id);
    const wire =
      out.find(w => w.fromPort === 'true') ??
      out.find(w => w.fromPort === 'out');
    const next = wire && whole.nodes.find(n => n.id === wire.toNodeId);
    if (!next || seen.has(next.id)) break;
    seen.add(next.id);
    chain.push(stepName(next, whole, types));
    at = next;
  }
  return `Next: when ${name} finishes, ${chain.join(' → ')}.`;
}
