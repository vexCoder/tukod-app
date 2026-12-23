import type {AgentProfile} from './profile';
import {Antigravity} from './profiles/antigravity';
import {ClaudeCode} from './profiles/claude-code';
import {readToolCall} from './tool-calls';
import type {Agent, AgentSummary, RawUpdate, ToolReading} from './types';

// Every agent tukod knows. Only this file names them; the rest of tukod picks
// one by id, from settings.
const profiles: AgentProfile[] = [new ClaudeCode(), new Antigravity()];

/** The agents tukod can start, e.g. for a settings dropdown. */
export function listAgents(): AgentSummary[] {
  return profiles.map(({id, name}) => ({id, name}));
}

/**
 * What a tool call's update says, as the agent with this id words it. `null`
 * for an agent tukod doesn't know, or an update of something else.
 */
export function readToolUpdate(
  id: string,
  update: RawUpdate,
): ToolReading | null {
  const profile = profiles.find(p => p.id === id);
  if (
    !profile ||
    (update.sessionUpdate !== 'tool_call' &&
      update.sessionUpdate !== 'tool_call_update')
  ) {
    return null;
  }
  return readToolCall(update, profile);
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
