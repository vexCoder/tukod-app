// What the Clear session inspector says (handover §6, The Clear session
// inspector): whose conversation it ends, and what the next Send to that
// agent starts with.
import type {WorkflowAgent} from '@/lib/api';

/** Which conversation it ends: each agent has one for the whole task. */
export function clearsWhat(agent: Pick<WorkflowAgent, 'name'>): string {
  return `${agent.name} has one conversation for the whole task. This ends it.`;
}

/** Where the task goes after it, and what the next Send starts the agent on. */
export function clearThen(name: string | null): string {
  return `The task goes on along its arrow. The Send after it starts the ${
    name ?? 'agent'
  } on a new conversation: tukod's instructions, its role, and that Send's message, nothing from before.`;
}
