// What Start a new conversation's inspector says (handover §6): whose
// conversation it ends, and what the next message to that agent starts with.
import type {WorkflowAgent} from '@/lib/api';

/** Which conversation it ends: each agent has one for the whole task. */
export function clearsWhat(agent: Pick<WorkflowAgent, 'name'>): string {
  return `${agent.name} has one conversation for the whole task. This ends it.`;
}

/** Where the task goes after it, and what the next message starts the agent on. */
export function clearThen(name: string | null): string {
  return `The task goes on along its arrow. The next message to ${
    name ?? 'the agent'
  } starts a new conversation: its instructions and that message, nothing from before.`;
}
