// Removing a project: what its dialog says, and where the app goes after.
import type {Chat, Project} from '@/lib/api';

/** What removing a project loses, then what it leaves, as its dialog says them. */
export function removalWords(
  project: Pick<Project, 'name' | 'path'>,
  /** How many tasks it has, once they are read. */
  tasks: number | undefined,
): {goes: string; stays: string} {
  const {name, path} = project;
  const rest = 'so do its chats, facts and labels';
  const goes =
    tasks === 0
      ? `tukod forgets ${name}: its chats, facts and labels go.`
      : tasks === 1
        ? `tukod forgets ${name}: its 1 task goes, with its worktrees and any changes still in them, and ${rest}.`
        : `tukod forgets ${name}: its ${tasks === undefined ? '' : `${tasks} `}tasks go, with their worktrees and any changes still in them, and ${rest}.`;
  return {
    goes,
    stays: `The repo stays as it is: ${path}, its files, commits and branches.`,
  };
}

/** Who is stopped first, while any of its agents is on a turn; nothing while none is. */
export function workingNote(working: number): string | null {
  if (working === 0) return null;
  return working === 1
    ? 'Its 1 working agent is stopped first.'
    : `Its ${working} working agents are stopped first.`;
}

/**
 * How many of a project's agents are on a turn, working or waiting on you:
 * its chats', and its work items'.
 */
export function workingAgents(
  sessions: ReadonlyArray<Pick<Chat, 'status'>>,
): number {
  return sessions.filter(s => s.status !== 'idle').length;
}

/**
 * The project the app opens once this one is removed: the one below it on
 * the rail, else the one above; none when it was the last.
 */
export function nextProject<P extends Pick<Project, 'id'>>(
  projects: readonly P[],
  removedId: string,
): P | undefined {
  const at = projects.findIndex(p => p.id === removedId);
  if (at === -1) return undefined;
  return projects[at + 1] ?? projects[at - 1];
}
