// Review notes: drafts the person writes about lines of a task's changes,
// until they ask for them all at once. One on a work item's line is asked
// of that work item; the rest are asked of the task as a whole.

import type {NotedLines} from '@tukod/ui';
import {listed} from './views';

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

/**
 * The agents that are told what is asked, by name: for a work item the one
 * that last did it, by `doers`, and for the rest `answerer`, as for a comment.
 */
export function toldOf(
  {items = [], text}: AskedChanges,
  doers: ReadonlyMap<number, string>,
  answerer: string | null,
): string[] {
  const names = items.map(i => doers.get(i.number) ?? answerer);
  if (text !== undefined) names.push(answerer);
  return [...new Set(names.filter(name => name !== null))];
}

/**
 * What asking does, in words, like `Sends 3 comments to Build. W1 and W3 are
 * done again.` `told` is the agents it goes to, or `null` when none can be
 * told yet. Empty while nothing is asked.
 */
export function willDo(
  {items = [], text}: AskedChanges,
  {
    notes,
    written,
    told,
  }: {notes: number; written: boolean; told: readonly string[] | null},
): string {
  if (items.length === 0 && text === undefined) return '';
  if (told === null) return 'Kept until work starts.';
  const what = [
    ...(written ? ['what you wrote'] : []),
    ...(notes > 0 ? [`${notes} ${notes === 1 ? 'comment' : 'comments'}`] : []),
  ].join(' and ');
  const to = told.length > 0 ? ` to ${listed(told)}` : '';
  const sends = `Sends ${what}${to}.`;
  if (items.length === 0) return sends;
  const names = listed(items.map(i => `W${i.number}`));
  return `${sends} ${names} ${items.length === 1 ? 'is' : 'are'} done again.`;
}
