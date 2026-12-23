import {readToolUpdate, type RawUpdate} from '@tukod/infra-agent';
import type {SessionEventRecord} from '@tukod/infra-db';

const TOOL_EVENTS = new Set(['tool_call', 'tool_update']);

/**
 * A logged event as it is told: a tool call's has what it says beside the
 * agent's own update, as `reading`, in the fields every agent shares. The log
 * keeps only the update, so events saved before are read the same way.
 */
export function withReading(
  event: SessionEventRecord,
  /** The coding agent that logged it, like `claude-code`. */
  agent: string,
): SessionEventRecord {
  if (!TOOL_EVENTS.has(event.type)) return event;
  const update = event.data as RawUpdate;
  const reading = readToolUpdate(agent, update);
  return reading === null ? event : {...event, data: {...update, reading}};
}
