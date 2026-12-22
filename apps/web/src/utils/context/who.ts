/** The agents tukod knows, by the profile id a session keeps. */
const AGENTS: Record<string, string> = {
  'claude-code': 'Claude Code',
  antigravity: 'Antigravity',
};

/** An agent's name, from its profile id: its id itself when tukod doesn't know it. */
export function agentName(agent: string): string {
  return AGENTS[agent] ?? agent;
}

/**
 * Whose context a work item's session holds: its agent on the work item,
 * like "Claude Code on W3", as its breakdown's head says it; and with the
 * column it works for first, like "In progress · Claude Code on W3", as its
 * entry in the properties says it. The work item's own session, kept by no
 * column, goes without one.
 */
export function whoOf(
  session: {columnId: string | null; agent: string},
  columns: ReadonlyArray<{id: string; name: string}>,
  number: number,
): {entry: string; head: string} {
  const head = `${agentName(session.agent)} on W${number}`;
  const column = columns.find(c => c.id === session.columnId);
  return {entry: column ? `${column.name} · ${head}` : head, head};
}
