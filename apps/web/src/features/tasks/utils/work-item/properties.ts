// What a work item's properties say in words: where it is and who is doing
// what, and whose each of its sessions is. Its sessions belong to the
// task's named agents, like Build; a column only says who works it.
import type {Chat, WorkflowAgent} from '@/lib/api';
import {agentName} from '@/utils/context/who';
import type {OneLine} from '../board/one-line';

/** Who is doing what on it: the named agent working now, and the one its column sends to. */
export interface Workers {
  /** The named agent on a turn for it now, like `Build`. */
  working: string | null;
  /** The named agent its column sends to as it comes in, if any. */
  worker: string | null;
}

/** What it is doing, after its column's name: what failed, needs you, or who works it. */
export function statusPhrase(
  line: OneLine | null,
  {working, worker}: Workers,
): string {
  switch (line?.tone) {
    case 'failed':
      return line.text;
    case 'needs-you':
      return [line.of, line.text, line.code].filter(Boolean).join(' ');
    case 'working':
      return `${working ?? worker ?? 'Its agent'} is working`;
    default:
      return worker === null ? 'Waits for you' : `${worker} is idle`;
  }
}

/** The named agent a session belongs to, like `Build`: `Agent` when the board no longer has it. */
export function agentOf(
  session: Pick<Chat, 'agentId'>,
  agents: ReadonlyArray<Pick<WorkflowAgent, 'id' | 'name'>>,
): string {
  return agents.find(a => a.id === session.agentId)?.name ?? 'Agent';
}

/**
 * Whose context a work item's session holds: its coding agent on the work
 * item, like `Claude Code on W3`, as its breakdown's head says it; and with
 * its named agent first, like `Build · Claude Code on W3`, as its entry in
 * the properties says it.
 */
export function contextWho(
  session: Pick<Chat, 'agentId' | 'agent'>,
  agents: ReadonlyArray<Pick<WorkflowAgent, 'id' | 'name'>>,
  number: number,
): {entry: string; head: string} {
  const head = `${agentName(session.agent)} on W${number}`;
  return {entry: `${agentOf(session, agents)} · ${head}`, head};
}
