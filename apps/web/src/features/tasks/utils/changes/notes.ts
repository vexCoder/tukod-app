// Review notes: drafts the person writes under lines of a task's changes,
// until they ask for them all at once. One on a work item's line is asked
// of that work item; the rest are asked of the task as a whole.

import type {NotedLines} from '@tukod/ui';

/** A note, with the lines it is about as they were when it was written. */
export interface ReviewNote extends NotedLines {
  id: string;
  /** The work item whose line it is under, by number. `null` for none's. */
  number: number | null;
  path: string;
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
      a.numbers.from - b.numbers.from ||
      (a.from.side === b.from.side ? 0 : a.from.side === 'old' ? -1 : 1) ||
      a.numbers.to - b.numbers.to,
  );
}

/** A fence longer than any the text has, so the text can't end it. */
function fenceFor(text: string): string {
  const longest = Math.max(
    0,
    ...(text.match(/`{3,}/g) ?? []).map(f => f.length),
  );
  return '`'.repeat(Math.max(3, longest + 1));
}

/** A note as its agent reads it: what the person wrote, then the lines it is about, as a diff. */
function noteText(note: ReviewNote): string {
  const {numbers, lines} = note;
  const where =
    numbers.from === numbers.to
      ? `line ${numbers.from}`
      : `lines ${numbers.from} to ${numbers.to}`;
  // Its numbers are then the file's before.
  const gone = lines.every(line => line.startsWith('-')) ? ' (removed)' : '';
  const code = lines.join('\n');
  const fence = fenceFor(code);
  return `${note.text.trim()}\n\n${note.path}, ${where}${gone}:\n${fence}diff\n${code}\n${fence}`;
}

/** What is asked for: of work items, by number, and of the task as a whole. */
export interface AskedChanges {
  items?: Array<{number: number; text: string}>;
  text?: string;
}

/**
 * The notes, and what the person wrote with them, as one request. What
 * they wrote is asked of `about`: the work item picked, or the whole task.
 * A note for a work item that is gone is asked of the whole task.
 */
export function changesOf(
  notes: readonly ReviewNote[],
  written: string,
  about: number | null,
  {paths, items}: {paths: readonly string[]; items: readonly number[]},
): AskedChanges {
  const parts = new Map<number | null, string[]>();
  const add = (number: number | null, text: string) => {
    const to = number !== null && items.includes(number) ? number : null;
    parts.set(to, [...(parts.get(to) ?? []), text]);
  };
  if (written.trim() !== '') add(about, written.trim());
  for (const note of inDiffOrder(notes, paths)) {
    add(note.number, noteText(note));
  }
  const asked = [...parts]
    .flatMap(([number, texts]) =>
      number === null ? [] : [{number, text: texts.join('\n\n')}],
    )
    .sort((a, b) => a.number - b.number);
  const whole = parts.get(null)?.join('\n\n');
  return {
    ...(asked.length > 0 && {items: asked}),
    ...(whole !== undefined && {text: whole}),
  };
}

/** What asking does, in words, like `W1 and W3 are done again`. */
export function willDo({items = [], text}: AskedChanges): string {
  const names = items.map(i => `W${i.number}`);
  const last = names.at(-1);
  const again =
    last === undefined
      ? null
      : names.length === 1
        ? `${last} is done again`
        : `${names.slice(0, -1).join(', ')} and ${last} are done again`;
  const added = text === undefined ? null : 'a new work item is added';
  const both = [again, added].filter(part => part !== null).join(', and ');
  return both === '' ? '' : both[0]!.toUpperCase() + both.slice(1);
}
