// What the Changes page lists and says: which work items changed each file
// and line, the colour each is tinted with, who works now, and where the
// task started.
import {anchorOf, type NoteAnchor, type NoteRange} from '@tukod/ui';
import type {ColumnColor, TaskDiff} from '@/lib/api';
import type {PatchFile, PatchLine} from './patch';

/** What the page shows: all the task's changes, or one work item's among them. */
export type ChangesPick = 'whole' | number;

/** The work items' colours, in turn. No green or red: those say added and removed. */
const COLORS: readonly ColumnColor[] = [
  'blue',
  'pink',
  'amber',
  'purple',
  'teal',
  'orange',
  'indigo',
];

/** The colour a work item's changes are tinted with, by its number: always the same. */
export function itemColor(number: number): ColumnColor {
  return COLORS[(number - 1) % COLORS.length]!;
}

/** A file of the task's changes, with the work items that changed it, by number. */
export interface OwnedFile extends PatchFile {
  owners: number[];
}

/** The work items whose span of lines this line is in. */
function ownersAt(
  spans: TaskDiff['files'][number]['added'],
  line: number,
): number[] {
  return spans.find(s => s.from <= line && line <= s.to)?.owners ?? [];
}

/**
 * The files with the work items that changed them, and each added or
 * removed line with the ones that changed it.
 */
export function withOwners(
  files: readonly PatchFile[],
  owned: TaskDiff['files'],
): OwnedFile[] {
  const byPath = new Map(owned.map(file => [file.path, file]));
  return files.map(file => {
    const its = byPath.get(file.path);
    if (!its) return {...file, owners: []};
    const ownersOf = (line: PatchLine): number[] => {
      if (line.kind === 'add') return ownersAt(its.added, line.newNumber!);
      return line.kind === 'remove'
        ? ownersAt(its.deleted, line.oldNumber!)
        : [];
    };
    return {
      ...file,
      owners: its.owners,
      hunks: file.hunks.map(hunk => ({
        ...hunk,
        lines: hunk.lines.map(line => {
          const owners = ownersOf(line);
          return owners.length > 0 ? {...line, owners} : line;
        }),
      })),
    };
  });
}

/** The files a work item changed. */
export function filesOf(
  files: readonly OwnedFile[],
  number: number,
): OwnedFile[] {
  return files.filter(file => file.owners.includes(number));
}

/** Each file a work item changed, with how many lines of its own are in it. */
export function countsOfItem(
  files: readonly OwnedFile[],
  number: number,
): Array<{path: string; added: number; removed: number}> {
  return filesOf(files, number).map(({path, hunks}) => {
    const lines = hunks
      .flatMap(h => h.lines)
      .filter(line => line.owners?.includes(number));
    return {
      path,
      added: lines.filter(l => l.kind === 'add').length,
      removed: lines.filter(l => l.kind === 'remove').length,
    };
  });
}

/** How many files a work item changed, and how many lines of its own. */
export function totalOfItem(
  files: readonly OwnedFile[],
  number: number,
): {files: number; added: number; removed: number} {
  const its = countsOfItem(files, number);
  return {
    files: its.length,
    added: its.reduce((sum, f) => sum + f.added, 0),
    removed: its.reduce((sum, f) => sum + f.removed, 0),
  };
}

/**
 * The work item a note on these lines is for: the one picked if it changed
 * any of them, else the last that changed the last changed one. `null` for
 * lines none of them changed.
 */
export function ownerOfLines(
  file: PatchFile,
  {from, to}: NoteRange,
  picked: number | null,
): number | null {
  const lines = file.hunks.flatMap(h => h.lines);
  const placeOf = (at: NoteAnchor) =>
    lines.findIndex(line => {
      const its = anchorOf(line);
      return its?.side === at.side && its.line === at.line;
    });
  const [first, last] = [placeOf(from), placeOf(to)];
  if (first < 0 || last < 0) return null;
  const owners = lines
    .slice(first, last + 1)
    .flatMap(line => line.owners ?? []);
  if (picked !== null && owners.includes(picked)) return picked;
  return owners.at(-1) ?? null;
}

/** Names as a sentence lists them: `Build`, `Build and Reviewer`, `A, B and C`. */
export function listed(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/** What a work item's head says while agents work on it. */
export function liveLine(names: readonly string[], number: number): string {
  const who = listed(names);
  return names.length > 1
    ? `${who} are working on W${number}. These are its changes so far.`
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

/** What All changes' head says under its title: what it is against. */
export function wholeLine(key: string, base: DiffBase | null): string {
  return base === null
    ? `${key}'s folder, against where it started`
    : `${key}'s folder, against ${startOf(base)}, where it started`;
}

/** What All changes says while nothing has changed. */
export function unchangedLine(key: string, base: DiffBase | null): string {
  if (base === null)
    return `Changes show here once ${key}'s work items are being done.`;
  return `${key}'s folder is still at ${startOf(base)}, where it started. Changes show here as its work items are done.`;
}
