// The lines around a file's changes, which git's diff leaves out: how many
// are hidden before each hunk and after the last, and the diff with the ones
// the person asked for put back, as lines nothing changed.
import type {OwnedFile} from './views';
import type {PatchHunk, PatchLine} from './patch';

/** How many lines a press shows, each way it goes. */
export const STEP = 20;

/** Lines of the file by number, both ends included. */
export interface LineSpan {
  from: number;
  to: number;
}

/** A hunk, with how many lines are hidden right before it. */
export interface ExpandedHunk extends PatchHunk {
  hidden: number;
}

export interface ExpandedFile extends OwnedFile {
  hunks: ExpandedHunk[];
  /** How many lines are hidden after its last hunk. */
  hiddenBelow: number;
}

/** The first line a hunk covers on a side: git names the one before when it covers none. */
const firstOf = (start: number, count: number) =>
  count === 0 ? start + 1 : start;
const oldFirst = (h: PatchHunk) => firstOf(h.oldStart, h.oldCount);
const newFirst = (h: PatchHunk) => firstOf(h.newStart, h.newCount);
/** The first line after a hunk, before and after. */
const oldEnd = (h: PatchHunk) => oldFirst(h) + h.oldCount;
const newEnd = (h: PatchHunk) => newFirst(h) + h.newCount;

/** The file's lines, without the empty one after its last newline. */
function linesOf(text: string): string[] {
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

/** The parts of the spans inside `within`, in order, those that touch as one. */
function clipped(spans: readonly LineSpan[], within: LineSpan): LineSpan[] {
  const parts: LineSpan[] = [];
  const inside = spans
    .map(s => ({
      from: Math.max(s.from, within.from),
      to: Math.min(s.to, within.to),
    }))
    .filter(s => s.from <= s.to)
    .sort((a, b) => a.from - b.from);
  for (const span of inside) {
    const last = parts.at(-1);
    if (last && span.from <= last.to + 1) last.to = Math.max(last.to, span.to);
    else parts.push(span);
  }
  return parts;
}

/** Two pieces of the diff, one right after the other, as one hunk. */
function joined(a: PatchHunk, b: PatchHunk): PatchHunk {
  return {
    header: '',
    oldStart: oldFirst(a),
    oldCount: a.oldCount + b.oldCount,
    newStart: newFirst(a),
    newCount: a.newCount + b.newCount,
    lines: [...a.lines, ...b.lines],
  };
}

const headerOf = (h: PatchHunk) =>
  `@@ -${h.oldStart},${h.oldCount} +${h.newStart},${h.newCount} @@`;

/**
 * The file with the lines in `shown` put back, by their numbers before, and
 * those in `noted`, by their numbers after, as a note is kept under them.
 * Hunks with nothing left between them become one. `null` when there is
 * nothing to put back: its text isn't known, or it is all in the diff, as a
 * new or deleted file is.
 */
export function expanded(
  file: OwnedFile,
  after: string | null,
  shown: readonly LineSpan[],
  noted: readonly LineSpan[] = [],
): ExpandedFile | null {
  if (
    after === null ||
    file.hunks.length === 0 ||
    file.status === 'added' ||
    file.status === 'deleted'
  ) {
    return null;
  }
  const lines = linesOf(after);
  const hunks: ExpandedHunk[] = [];
  let hidden = 0;
  /** Puts a piece after the ones there, in the last hunk if nothing is hidden between. */
  const put = (piece: PatchHunk) => {
    const last = hunks.at(-1);
    if (last && hidden === 0) {
      const whole = joined(last, piece);
      hunks[hunks.length - 1] = {
        ...whole,
        header: headerOf(whole),
        hidden: last.hidden,
      };
    } else hunks.push({...piece, hidden});
    hidden = 0;
  };
  /** Passes the unchanged lines from `from` up to `end`, `shift` further on after than before. */
  const pass = (from: number, end: number, shift: number) => {
    const wanted = [
      ...shown,
      ...noted.map(n => ({from: n.from - shift, to: n.to - shift})),
    ];
    let at = from;
    for (const part of clipped(wanted, {from, to: end - 1})) {
      hidden += part.from - at;
      const count = part.to - part.from + 1;
      const piece: PatchHunk = {
        header: '',
        oldStart: part.from,
        oldCount: count,
        newStart: part.from + shift,
        newCount: count,
        lines: Array.from({length: count}, (_, i): PatchLine => {
          const number = part.from + shift + i;
          return {
            kind: 'context',
            text: (lines[number - 1] ?? '').replace(/\r$/, ''),
            oldNumber: part.from + i,
            newNumber: number,
            noNewline: number === lines.length && !after.endsWith('\n'),
          };
        }),
      };
      put({...piece, header: headerOf(piece)});
      at = part.to + 1;
    }
    hidden += end - at;
  };

  let next = {before: 1, after: 1};
  for (const hunk of file.hunks) {
    pass(next.before, oldFirst(hunk), next.after - next.before);
    put(hunk);
    next = {before: oldEnd(hunk), after: newEnd(hunk)};
  }
  const shift = next.after - next.before;
  pass(next.before, lines.length + 1 - shift, shift);
  return {...file, hunks, hiddenBelow: hidden};
}

/**
 * The lines a press shows, by their numbers before: from the hunk at `at`
 * up, and from the one before it down, or down from the last when `at` is
 * past it. All of them once no more than one step is left.
 */
export function spansToShow(
  file: Pick<ExpandedFile, 'hunks' | 'hiddenBelow'>,
  at: number,
): LineSpan[] {
  const above = file.hunks[at - 1];
  const below = file.hunks[at];
  const hidden = below ? below.hidden : file.hiddenBelow;
  const step = Math.min(hidden, STEP);
  const spans: LineSpan[] = [];
  if (above) {
    const from = oldEnd(above);
    spans.push({from, to: from + step - 1});
  }
  if (below && hidden > (above ? step : 0)) {
    const to = oldFirst(below) - 1;
    spans.push({from: to - step + 1, to});
  }
  return spans;
}
