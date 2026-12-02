// A work item's Agents property (handover §6b, The Agents property): one row
// per named agent that has talked about it, with its current conversation.
// A cleared conversation is never current: between a clear and the next
// Send, the row says when it was cleared. The board's work item has only its
// agents' current sessions; when each was cleared comes from its story.
import type {
  Chat,
  SessionStatus,
  WorkflowAgent,
  WorkItemEvent,
} from '@/lib/api';
import {STORY} from './activity';

/** One named agent's row: its name, whether it works now, and its conversation in words. */
export interface AgentRow {
  name: string;
  working: boolean;
  /** Like `idle · its conversation since 13:40` or `no conversation · cleared at 14:09`. */
  line: string;
}

const STATES: Record<SessionStatus, string> = {
  idle: 'idle',
  working: 'working',
  waiting: 'waiting on you',
};

/** Where the workflow last cleared the agent's session in the story, by index; -1 if never. */
function lastCleared(name: string, events: readonly WorkItemEvent[]): number {
  return events.findLastIndex(
    event =>
      event.author === STORY &&
      event.type === 'session_cleared' &&
      (event.data as {agent?: unknown} | null)?.agent === name,
  );
}

/**
 * The rows of the named agents that have talked about the work item, in
 * the board's order, from its events oldest first: one with a session now
 * says what it is doing and since when its conversation runs, a new one
 * after a clear; one cleared since says when. A named agent whose session
 * isn't the item's own, as one per task, says only since when it has
 * talked about the item.
 */
export function agentRows(
  agents: ReadonlyArray<Pick<WorkflowAgent, 'id' | 'name'>>,
  sessions: ReadonlyArray<Pick<Chat, 'agentId' | 'status' | 'createdAt'>>,
  events: readonly WorkItemEvent[],
  clock: (at: Date) => string,
): AgentRow[] {
  return agents.flatMap(agent => {
    const session = sessions.findLast(s => s.agentId === agent.id);
    const at = lastCleared(agent.name, events);
    const cleared = at === -1 ? null : events[at]!.createdAt;
    if (session && (cleared === null || session.createdAt >= cleared)) {
      const conversation =
        cleared === null ? 'its conversation' : 'a new conversation';
      return [
        {
          name: agent.name,
          working: session.status === 'working',
          line: `${STATES[session.status]} · ${conversation} since ${clock(session.createdAt)}`,
        },
      ];
    }
    if (cleared !== null) {
      const since = events.slice(at + 1).find(e => e.author === agent.name);
      return [
        {
          name: agent.name,
          working: false,
          line:
            since === undefined
              ? `no conversation · cleared at ${clock(cleared)}`
              : `a new conversation since ${clock(since.createdAt)}`,
        },
      ];
    }
    const first = events.find(e => e.author === agent.name);
    return first
      ? [
          {
            name: agent.name,
            working: false,
            line: `its conversation since ${clock(first.createdAt)}`,
          },
        ]
      : [];
  });
}
