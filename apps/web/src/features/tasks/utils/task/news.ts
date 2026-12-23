// What came on top of a task's activity while its reader is further down.
import type {ActivityEntry} from './activity';
import type {Step} from './steps';

/**
 * What of an entry is worth going up for: a comment, a message, or what
 * happened to the task. What an agent does between messages isn't.
 */
function thingsOf(entry: ActivityEntry): string[] {
  return entry.kind === 'agent'
    ? entry.events.filter(e => e.type === 'message').map(e => e.id)
    : [entry.id];
}

/** The ids of what is in the steps, to know later what is new. */
export function thingsIn(steps: readonly Step[]): string[] {
  return steps.flatMap(step => step.entries.flatMap(thingsOf));
}

/**
 * The steps above the one being read, newest first; none at the top, or when
 * that step isn't there any more.
 */
export function above(steps: readonly Step[], reading: string | null): Step[] {
  const at = steps.findIndex(step => step.id === reading);
  return steps.slice(0, Math.max(at, 0));
}
