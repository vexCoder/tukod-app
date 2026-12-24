// The person's comments on lines of a task's changes, and asking for them as
// changes, all at once. One on a work item's line is asked of that work item;
// the rest are asked of the task as a whole.

import type {DiffNoteData, NoteState} from '@tukod/ui';
import type {CodeComment} from '@/lib/api';
import {listed} from './views';

/** Where a comment is at: open until it is sent as a request for changes, or an agent is through with it. */
export function stateOf({
  askedAt,
  doneAt,
}: Pick<CodeComment, 'askedAt' | 'doneAt'>): NoteState {
  if (doneAt !== null) return 'done';
  return askedAt === null ? 'open' : 'asked';
}

/** A comment as the diff shows it under its lines. */
export function noteOf(comment: CodeComment): DiffNoteData {
  const {id, number, place, text, outcome} = comment;
  const {from, to, numbers} = place;
  return {
    id,
    name: `C${number}`,
    text,
    from,
    to,
    numbers,
    state: stateOf(comment),
    outcome,
  };
}

/** The lines a comment is about, in words: `line 4`, or `lines 4 to 6`. */
export function linesOf({
  numbers: {from, to},
}: Pick<CodeComment['place'], 'numbers'>): string {
  return from === to ? `line ${from}` : `lines ${from} to ${to}`;
}

/**
 * The comments in the order the diff shows them: by their file's place in
 * `paths`, files it doesn't have last, then by line.
 */
export function inDiffOrder(
  notes: readonly CodeComment[],
  paths: readonly string[],
): CodeComment[] {
  const place = (path: string) => {
    const at = paths.indexOf(path);
    return at < 0 ? paths.length : at;
  };
  return [...notes].sort(
    ({path: one, place: a}, {path: other, place: b}) =>
      place(one) - place(other) ||
      one.localeCompare(other) ||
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

/** A comment as its agent reads it: its number and what the person wrote, then the lines it is about, as a diff. */
function noteText({number, path, place, text}: CodeComment): string {
  const {lines} = place;
  // Its numbers are then the file's before.
  const gone = lines.every(line => line.startsWith('-')) ? ' (removed)' : '';
  const code = lines.join('\n');
  const fence = fenceFor(code);
  return `C${number}: ${text}\n\n${path}, ${linesOf(place)}${gone}:\n${fence}diff\n${code}\n${fence}`;
}

/** What is asked for: of work items, by number, and of the task as a whole. */
export interface AskedChanges {
  items?: Array<{number: number; text: string}>;
  text?: string;
}

/**
 * The comments, and what the person wrote with them, as one request. What
 * they wrote is asked of `about`: the work item picked, or the whole task.
 * A comment for a work item that is gone is asked of the whole task.
 */
export function changesOf(
  notes: readonly CodeComment[],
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
    add(note.item, noteText(note));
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
