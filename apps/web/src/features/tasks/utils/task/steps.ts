// A task's activity as its page tells it: in steps, the newest on top, each
// read from top to bottom, so an answer stays under what it answers.
import type {ActivityEntry} from './activity';

export interface Step {
  /** Its first entry's. */
  id: string;
  /** What happened in it, in order. */
  entries: ActivityEntry[];
}

/** Whether it starts a step: a person's comment, a workflow's message or a move. */
function starts(entry: ActivityEntry): boolean {
  switch (entry.kind) {
    case 'said':
      return entry.mine;
    case 'sent':
      return true;
    case 'event':
      return entry.event.type === 'moved';
    case 'agent':
      return false;
  }
}

/** The activity's entries, oldest first, as its steps, newest first. */
export function stepsOf(entries: readonly ActivityEntry[]): Step[] {
  const steps: Step[] = [];
  for (const entry of entries) {
    const step = steps[0];
    if (step === undefined || starts(entry)) {
      steps.unshift({id: entry.id, entries: [entry]});
    } else {
      step.entries.push(entry);
    }
  }
  return steps;
}
