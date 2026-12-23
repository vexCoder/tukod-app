import type {CodeSpan} from '../code/CodeText';
import type {DiffLineData} from './types';

/** The text in the pieces a change is told in: words, runs of space, and single marks. */
const piecesOf = (text: string) =>
  text.match(/[\p{L}\p{N}]+|\s+|[^\p{L}\p{N}\s]/gu) ?? [];

const lengthOf = (pieces: readonly string[]) => pieces.join('').length;
const inkOf = (pieces: readonly string[]) =>
  pieces.join('').replace(/\s/g, '').length;

/**
 * The words that differ between a line and what it became: from the first
 * that does to the last, in each. `null` when they have less than half of
 * the shorter one in common, as then the whole line is new.
 */
export function wordsChanged(
  before: string,
  after: string,
): {before: CodeSpan; after: CodeSpan} | null {
  const [old, now] = [piecesOf(before), piecesOf(after)];
  const most = Math.min(old.length, now.length);
  let start = 0;
  while (start < most && old[start] === now[start]) start += 1;
  let end = 0;
  while (end < most - start && old.at(-1 - end) === now.at(-1 - end)) end += 1;
  const same = [...old.slice(0, start), ...old.slice(old.length - end)];
  if (inkOf(same) * 2 < Math.min(inkOf(old), inkOf(now))) return null;
  const from = lengthOf(old.slice(0, start));
  const tail = lengthOf(old.slice(old.length - end));
  return {
    before: {from, to: before.length - tail},
    after: {from, to: after.length - tail},
  };
}

/**
 * The words that changed in each of a hunk's lines, by the line's place:
 * removed lines are paired with the added ones right after them, in order.
 */
export function changedWords(
  lines: readonly DiffLineData[],
): ReadonlyMap<number, CodeSpan> {
  const spans = new Map<number, CodeSpan>();
  let at = 0;
  const run = (kind: DiffLineData['kind']) => {
    const from = at;
    while (lines[at]?.kind === kind) at += 1;
    return {from, count: at - from};
  };
  while (at < lines.length) {
    run('context');
    const removed = run('remove');
    const added = run('add');
    for (let i = 0; i < Math.min(removed.count, added.count); i += 1) {
      const [old, now] = [removed.from + i, added.from + i];
      const words = wordsChanged(lines[old]!.text, lines[now]!.text);
      if (!words) continue;
      if (words.before.to > words.before.from) spans.set(old, words.before);
      if (words.after.to > words.after.from) spans.set(now, words.after);
    }
  }
  return spans;
}
