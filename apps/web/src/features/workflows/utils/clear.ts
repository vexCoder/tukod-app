// What the Clear session inspector says (handover §6, The Clear session
// inspector): whose conversation it ends, and what the next Send to that
// agent starts with.
import type {WorkflowAgent} from '@/lib/api';

/**
 * Which conversation it ends, by how many of the agent there are: a per-task
 * agent's for the whole task, a per-item agent's for that item only.
 */
export function clearsWhat(
  agent: Pick<WorkflowAgent, 'name' | 'scope'>,
): string {
  return agent.scope === 'task'
    ? `${agent.name} is one per task, so this ends its conversation for the whole task. For an agent that's one per item, it ends that item's conversation only.`
    : `${agent.name} is one per item, so this ends that item's conversation only. For an agent that's one per task, it ends its conversation for the whole task.`;
}

/** Where the item goes after it, and what the next Send starts the agent on. */
export function clearThen(name: string | null): string {
  return `The item goes on along its arrow. The Send after it starts the ${
    name ?? 'agent'
  } on a new conversation: tukod's instructions, its role, and that Send's message, nothing from before.`;
}
