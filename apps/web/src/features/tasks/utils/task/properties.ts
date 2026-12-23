// What a task's properties say in words: whose each of its sessions is. Its sessions belong to the workflow's named agents,
// like Build.
import type {Chat, WorkflowAgent} from '@/lib/api';
import {agentName} from '@/utils/context/who';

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
