// What a task's properties say in words: what it is doing, and whose each
// of its sessions is. Its sessions belong to the workflow's named agents,
// like Build.
import type {BoardTask, Chat, WorkflowAgent} from '@/lib/api';
import {agentName} from '@/utils/context/who';

const WAITS: Record<NonNullable<BoardTask['attention']>['kind'], string> = {
  question: 'Waits for your answer',
  permission: 'Waits for your OK',
  refused: 'Waits for you',
  stopped: 'Stopped',
  would_lose: 'Not approved yet',
};

/** What it is doing, after its column's name: what waits on you, or who works. */
export function statusPhrase(
  task: Pick<
    BoardTask,
    'attention' | 'workItems' | 'cancelledAt' | 'approvedAt'
  >,
  working: readonly string[],
): string {
  if (task.cancelledAt !== null) return 'Cancelled';
  if (task.approvedAt !== null) return 'Approved';
  if (task.attention !== null) return WAITS[task.attention.kind];
  if (working.length === 0) return 'Nothing runs now';
  const item = task.workItems.find(i => i.status === 'active');
  const who = working.join(' and ');
  const are = working.length === 1 ? 'is' : 'are';
  return item ? `${who} ${are} doing W${item.number}` : `${who} ${are} working`;
}

/** The named agent a session belongs to, like `Build`: `Agent` when the board no longer has it. */
export function agentOf(
  session: Pick<Chat, 'agentId'>,
  agents: ReadonlyArray<Pick<WorkflowAgent, 'id' | 'name'>>,
): string {
  return agents.find(a => a.id === session.agentId)?.name ?? 'Agent';
}

/**
 * Whose context a task's session holds: its coding agent on the task, like
 * `Claude Code on TUK-12`, as its breakdown's head says it; and with its
 * named agent first, like `Build · Claude Code`, as its entry in the
 * properties says it.
 */
export function contextWho(
  session: Pick<Chat, 'agentId' | 'agent'>,
  agents: ReadonlyArray<Pick<WorkflowAgent, 'id' | 'name'>>,
  key: string,
): {entry: string; head: string} {
  const agent = agentName(session.agent);
  return {
    entry: `${agentOf(session, agents)} · ${agent}`,
    head: `${agent} on ${key}`,
  };
}
