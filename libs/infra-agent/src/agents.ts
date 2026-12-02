import type {AgentProfile} from './profile';
import {ClaudeCode} from './profiles/claude-code';
import type {Agent, AgentSummary} from './types';

// Every agent tukod knows. Only this file names them; the rest of tukod picks
// one by id, from settings.
const profiles: AgentProfile[] = [new ClaudeCode()];

/** The agents tukod can start, e.g. for a settings dropdown. */
export function listAgents(): AgentSummary[] {
  return profiles.map(({id, name, modes, models, efforts}) => ({
    id,
    name,
    modes,
    models,
    efforts,
  }));
}

/** Starts the agent with this id, like `claude-code`. */
export async function startAgent(id: string): Promise<Agent> {
  const profile = profiles.find(p => p.id === id);
  if (!profile) {
    const known = profiles.map(p => p.id).join(', ');
    throw new Error(`Unknown agent "${id}". Known agents: ${known}`);
  }
  return profile.start();
}
