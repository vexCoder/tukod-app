// What the Changes page lists and says: the work items in plan order, which
// of them each of the whole task's files comes from, the files none of them
// touch, who is working on one now, and where the whole task started.
import type {PatchFile} from './patch';

/** What the page shows on its right: the whole task, one work item, or what no work item made. */
export type ChangesPick =
  | {kind: 'whole'}
  | {kind: 'item'; number: number}
  | {kind: 'loose'};

/**
 * The work items in plan order: by their milestone's number, then their
 * own, and the ones in no milestone last.
 */
export function planOrder<
  T extends {number: number; milestoneId: string | null},
>(
  items: readonly T[],
  milestones: ReadonlyArray<{id: string; number: number}>,
): T[] {
  const place = new Map(milestones.map(m => [m.id, m.number]));
  const rank = (item: T) =>
    item.milestoneId === null
      ? Number.POSITIVE_INFINITY
      : (place.get(item.milestoneId) ?? Number.POSITIVE_INFINITY);
  return [...items].sort((a, b) => rank(a) - rank(b) || a.number - b.number);
}

/** Whether two files are the same one, by where either is now or was before a rename. */
function same(
  a: Pick<PatchFile, 'path' | 'oldPath'>,
  b: Pick<PatchFile, 'path' | 'oldPath'>,
): boolean {
  const names = new Set([a.path, a.oldPath].filter(n => n !== null));
  return names.has(b.path) || (b.oldPath !== null && names.has(b.oldPath));
}

/** The work items whose own changes touch the file, by number, in the order given. */
export function ownersOf(
  file: Pick<PatchFile, 'path' | 'oldPath'>,
  items: ReadonlyMap<number, readonly PatchFile[]>,
): number[] {
  return [...items]
    .filter(([, files]) => files.some(f => same(f, file)))
    .map(([number]) => number);
}

/** The whole task's files that no work item's own changes touch. */
export function looseFiles(
  whole: readonly PatchFile[],
  items: ReadonlyMap<number, readonly PatchFile[]>,
): PatchFile[] {
  return whole.filter(file => ownersOf(file, items).length === 0);
}

/**
 * The names of the agents working on the work item now: each working
 * session's named agent, once each, oldest session first.
 */
export function workingNames(
  item: {sessions: ReadonlyArray<{status: string; agentId: string | null}>},
  agents: ReadonlyArray<{id: string; name: string}>,
): string[] {
  const names = item.sessions
    .filter(s => s.status === 'working')
    .map(s => agents.find(a => a.id === s.agentId)?.name ?? 'An agent');
  return [...new Set(names)];
}

/** Names as a sentence lists them: `Build`, `Build and Reviewer`, `A, B and C`. */
export function listed(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/** What a work item's head says while its agents work on it. */
export function liveLine(names: readonly string[], number: number): string {
  const who = listed(names);
  return names.length > 1
    ? `${who} are working on W${number}. These are their changes so far.`
    : `${who} is working on W${number}. These are its changes so far.`;
}

/** Where a diff starts: the branch it was made from, if it says, and the commit. */
export interface DiffBase {
  branch: string | null;
  commit: string;
}

/** A commit as the page shows it: its first seven characters. */
export function shortCommit(commit: string): string {
  return commit.slice(0, 7);
}

/** Where a diff starts, as the page says it: `dev @ 3f9c2a1`, or `3f9c2a1` without a branch. */
export function startOf(base: DiffBase): string {
  const commit = shortCommit(base.commit);
  return base.branch === null ? commit : `${base.branch} @ ${commit}`;
}

/** What the whole task's head says under its title: what it is against. */
export function wholeLine(key: string, base: DiffBase | null): string {
  return base === null
    ? `${key}'s combined folder, against where it started`
    : `${key}'s combined folder, against ${startOf(base)}, where it started`;
}

/** What the whole task says while it has changed nothing. */
export function unchangedLine(key: string, base: DiffBase | null): string {
  const where =
    base === null
      ? 'where it started'
      : `at ${startOf(base)}, where it started`;
  return `${key}'s combined folder is still ${where}. Changes show here as its work items run.`;
}
