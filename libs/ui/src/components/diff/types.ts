// What the diff components show: a file's changes as git gives them, read
// into hunks and numbered lines, and the comments under its lines.

/** How a file changed: A, M, D or R on its header. */
export type DiffFileStatus = 'added' | 'modified' | 'deleted' | 'renamed';

export interface DiffLineData {
  kind: 'add' | 'remove' | 'context';
  /** The line itself, without its sign. */
  text: string;
  /** Its number in the file before; `null` for an added line. */
  oldNumber: number | null;
  /** Its number in the file after; `null` for a removed line. */
  newNumber: number | null;
  /** The file ends with it, with no newline after it. */
  noNewline?: boolean;
  /** The work items that changed it, by number: it's tinted with their colours. */
  owners?: readonly number[];
}

export interface DiffHunkData {
  /** Its `@@ … @@` line. */
  header: string;
  lines: readonly DiffLineData[];
  /** How many of the file's lines are hidden right before it, if that is known. */
  hidden?: number;
}

export interface DiffFileData {
  path: string;
  /** Where it was before a rename. */
  oldPath?: string | null;
  status: DiffFileStatus;
  added: number;
  removed: number;
  /**
   * A binary file's sizes in bytes, before and after: `null` where it
   * wasn't there, or isn't known. `null` for text.
   */
  binary?: {oldSize: number | null; newSize: number | null} | null;
  /** Its mode before and after, like `100644` and `100755`, if only that changed. */
  mode?: {from: string; to: string} | null;
  hunks: readonly DiffHunkData[];
  /** How many of its lines are hidden after the last hunk, if that is known. */
  hiddenBelow?: number;
}

/** A file's whole text on each side of the diff: `null` where it isn't there, or isn't known. */
export interface DiffFileText {
  before: string | null;
  after: string | null;
}

/** A line of the diff, by its number in the file before (a removed line) or after. */
export interface NoteAnchor {
  side: 'old' | 'new';
  line: number;
}

/** The lines a comment is about; it sits under the last. */
export interface NoteRange {
  from: NoteAnchor;
  to: NoteAnchor;
  /** Their numbers in the file after, or before when all of them were removed. */
  numbers: {from: number; to: number};
}

/** The lines a new comment is about, each with its sign, as git prints it. */
export interface NotedLines extends NoteRange {
  lines: string[];
}

export interface DiffNoteData extends NoteRange {
  id: string;
  /** What names it, like `C1`. */
  name: string;
  text: string;
  /** It was sent as a request for changes, or an agent is through with it. */
  state?: NoteState;
  /** What the agent did about it, or its answer. */
  outcome?: string | null;
}

export type NoteState = 'open' | 'asked' | 'done';

/** Why a file shows folded: how many lines it changes, and whether a tool made it. */
export interface DiffFolded {
  lines: number;
  generated: boolean;
}

/** The place a line takes a note at: a removed line's number before, any other's after. */
export function anchorOf(line: DiffLineData): NoteAnchor | null {
  const number = line.kind === 'remove' ? line.oldNumber : line.newNumber;
  if (number === null) return null;
  return {side: line.kind === 'remove' ? 'old' : 'new', line: number};
}

export const sameAnchor = (a: NoteAnchor, b: NoteAnchor) =>
  a.side === b.side && a.line === b.line;

const GIT_SIGN = {add: '+', remove: '-', context: ' '} as const;

/** The lines a note is about, from the ones it covers on screen: one at least. */
export function notedLines(lines: readonly DiffLineData[]): NotedLines {
  const after = lines.filter(l => l.kind !== 'remove');
  const numbers =
    after.length > 0
      ? after.map(l => l.newNumber!)
      : lines.map(l => l.oldNumber!);
  return {
    from: anchorOf(lines[0]!)!,
    to: anchorOf(lines.at(-1)!)!,
    numbers: {from: numbers[0]!, to: numbers.at(-1)!},
    lines: lines.map(l => `${GIT_SIGN[l.kind]}${l.text}`),
  };
}

/** What a note says it is about: `Line 86`, or `Lines 86 to 88`. */
export function linesLabel({numbers}: Pick<NoteRange, 'numbers'>): string {
  const {from, to} = numbers;
  return from === to ? `Line ${from}` : `Lines ${from} to ${to}`;
}

/** A size in bytes as people read it: `812 B`, `18.2 KB`, `3.4 MB`. */
export function sizeOf(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
}

/** A count with its thousands marked, as the design writes them: `1,315`. */
export function countOf(value: number): string {
  return value.toLocaleString('en-US');
}
