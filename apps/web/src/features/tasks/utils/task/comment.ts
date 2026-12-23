// Whom a comment on a task goes to, before it is sent: the agents it names,
// like `@Reviewer`, else the one that answers, as the board picks them.
import type {SessionStatus, TaskAgent} from '@/lib/api';

const escaped = (text: string) => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');

/** The agents of these that the comment names, each once. */
function mentioned<A extends Pick<TaskAgent, 'name'>>(
  text: string,
  agents: readonly A[],
): A[] {
  let rest = text.toLowerCase();
  // Longest first, so `@Build lead` isn't taken for Build.
  return [...agents]
    .sort((a, b) => b.name.length - a.name.length)
    .filter(({name}) => {
      const mention = new RegExp(
        `(^|[^\\p{L}\\p{N}])@${escaped(name.toLowerCase())}(?![\\p{L}\\p{N}])`,
        'gu',
      );
      if (rest.search(mention) === -1) return false;
      rest = rest.replace(mention, '$1');
      return true;
    });
}

/**
 * What sending the comment interrupts: the agents it goes to that are on a
 * turn now, and what the comment box says of them. One that waits for an
 * answer isn't interrupted: the comment talks it over.
 */
export function interruptedBy(
  text: string,
  agents: ReadonlyArray<Pick<TaskAgent, 'name' | 'running' | 'why'>>,
  answerer: string | null | undefined,
): {status: SessionStatus; hint: string} {
  const named = mentioned(text, agents);
  const to = named.length > 0 ? named : agents.filter(a => a.name === answerer);
  const asks = to.filter(a => a.why === 'permission' || a.why === 'question');
  const busy = to.filter(a => a.running || a.why === 'permission');
  return {
    status: asks.length > 0 ? 'waiting' : busy.length > 0 ? 'working' : 'idle',
    hint:
      busy.length === 0
        ? 'Enter to send · Shift+Enter for a new line'
        : `Enter interrupts ${busy.map(a => a.name).join(' and ')} and sends it`,
  };
}
