// Review notes: drafts the person writes under lines of a work item's
// changes, until they send them to its agent as one comment, each quoting
// the file and line it is about.

/** Which side of the diff a line is on: before for a removed line, after for the rest. */
export type NoteSide = 'old' | 'new';

export interface ReviewNote {
  id: string;
  /** The work item it is for, by number. */
  number: number;
  path: string;
  side: NoteSide;
  /** The line's number on its side. */
  line: number;
  /** The line it is under, as it was when written. */
  code: string;
  text: string;
}

/**
 * The notes in the order the diff shows them: by their file's place in
 * `paths`, files it doesn't have last, then by line.
 */
export function inDiffOrder(
  notes: readonly ReviewNote[],
  paths: readonly string[],
): ReviewNote[] {
  const place = (path: string) => {
    const at = paths.indexOf(path);
    return at < 0 ? paths.length : at;
  };
  return [...notes].sort(
    (a, b) =>
      place(a.path) - place(b.path) ||
      a.path.localeCompare(b.path) ||
      a.line - b.line ||
      (a.side === b.side ? 0 : a.side === 'old' ? -1 : 1),
  );
}

/**
 * The notes as one comment to the work item's agent: each says its file
 * and line, quotes the line, then says what the person wrote.
 */
export function reviewComment(
  number: number,
  notes: readonly ReviewNote[],
  paths: readonly string[],
): string {
  const count =
    notes.length === 1 ? 'A review note' : `${notes.length} review notes`;
  const parts = inDiffOrder(notes, paths).map(note => {
    const where = `${note.path}, line ${note.line}${note.side === 'old' ? ' (removed)' : ''}:`;
    return `${where}\n> ${note.code}\n\n${note.text.trim()}`;
  });
  return [`${count} on W${number}'s changes.`, ...parts].join('\n\n');
}
