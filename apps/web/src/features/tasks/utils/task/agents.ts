// A task's Agents property: one row per named agent that has worked on it,
// saying whether it runs, or why it stopped. One whose conversation the
// workflow ended has no session on the board's task: its row comes from the
// task's story.
import type {TaskAgent, TaskEvent, WorkflowAgent} from '@/lib/api';
import {STORY} from './activity';

/** One named agent's row. */
export interface AgentRow {
  id: string;
  name: string;
  /** The coding agent it runs on, like `claude-code`. */
  agent: string;
  running: boolean;
  /** It stopped before it was done, so it can go on. */
  canContinue: boolean;
  /** Like `running · 2:14` or `stopped by you`. */
  line: string;
  tone: 'failed' | 'needs-you' | 'quiet';
}

/** How long it runs, like `2:14` or `1:02:09`. */
export function runningFor(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const two = (n: number) => String(n).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = two(seconds % 60);
  return hours > 0 ? `${hours}:${two(minutes)}:${rest}` : `${minutes}:${rest}`;
}

/** What the agent does, or why it stopped. */
function lineOf(
  {running, why, message, question, at}: TaskAgent,
  now: Date,
  clock: (at: Date) => string,
): Pick<AgentRow, 'line' | 'tone'> {
  const quiet = (line: string) => ({line, tone: 'quiet' as const});
  if (running) {
    return quiet(
      at === null
        ? 'running'
        : `running · ${runningFor(now.getTime() - at.getTime())}`,
    );
  }
  switch (why) {
    case 'stopped':
      return quiet(
        message === null ? 'stopped by you' : `stopped · ${message}`,
      );
    case 'told':
      return quiet(`stopped · ${message ?? 'you told it to wait'}`);
    case 'loop':
      return quiet(`stopped · ${message ?? 'went round too often on its own'}`);
    case 'unanswered':
      return quiet('stopped · its question was removed');
    case 'failed':
      return {
        line: `stopped · failed: ${message ?? 'its turn ended early'}`,
        tone: 'failed',
      };
    case 'question':
      return {
        line: `stopped · asked you ${question === null ? 'a question' : `Q${question}`}`,
        tone: 'needs-you',
      };
    case 'permission':
      return {line: 'stopped · asks for your OK', tone: 'needs-you'};
    default:
      return quiet(
        at === null ? 'stopped' : `stopped · finished at ${clock(at)}`,
      );
  }
}

/** When the workflow last ended the agent's conversation, if it did. */
function endedAt(name: string, events: readonly TaskEvent[]): Date | null {
  return (
    events.findLast(
      event =>
        event.author === STORY &&
        event.type === 'session_cleared' &&
        (event.data as {agent?: unknown} | null)?.agent === name,
    )?.createdAt ?? null
  );
}

/**
 * The rows of the named agents that have worked on the task, in the
 * workflow's order, from what the board says each is doing now and the
 * task's events, oldest first.
 */
export function agentRows(
  named: ReadonlyArray<Pick<WorkflowAgent, 'id' | 'name' | 'agent'>>,
  agents: readonly TaskAgent[],
  events: readonly TaskEvent[],
  now: Date,
  clock: (at: Date) => string,
): AgentRow[] {
  return named.flatMap(({id, name, agent}) => {
    const on = agents.find(a => a.id === id);
    if (on) {
      const {running, canContinue} = on;
      return [
        {id, name, agent, running, canContinue, ...lineOf(on, now, clock)},
      ];
    }
    const ended = endedAt(name, events);
    if (ended === null) return [];
    return [
      {
        id,
        name,
        agent,
        running: false,
        canContinue: false,
        line: `stopped · its conversation ended at ${clock(ended)}`,
        tone: 'quiet' as const,
      },
    ];
  });
}
