// A line diff of two texts, as a session's edits show them: what a work
// item's changes list and how many lines a tool call added and removed.

export interface DiffLine {
  kind: 'add' | 'remove' | 'context';
  text: string;
}

/** The lines of a text; none for an empty one. */
function linesOf(text: string): string[] {
  if (text === '') return [];
  return text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
}

/** The lines removed, added and kept from one text to the other, in order. */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = linesOf(before);
  const b = linesOf(after);
  // The longest run kept in both, by dynamic programming from the ends.
  const keep: number[][] = Array.from({length: a.length + 1}, () =>
    Array.from({length: b.length + 1}, () => 0),
  );
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      keep[i]![j] =
        a[i] === b[j]
          ? keep[i + 1]![j + 1]! + 1
          : Math.max(keep[i + 1]![j]!, keep[i]![j + 1]!);
    }
  }
  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      lines.push({kind: 'context', text: a[i]!});
      i += 1;
      j += 1;
    } else if (keep[i + 1]![j]! >= keep[i]![j + 1]!) {
      lines.push({kind: 'remove', text: a[i]!});
      i += 1;
    } else {
      lines.push({kind: 'add', text: b[j]!});
      j += 1;
    }
  }
  for (; i < a.length; i += 1) lines.push({kind: 'remove', text: a[i]!});
  for (; j < b.length; j += 1) lines.push({kind: 'add', text: b[j]!});
  return lines;
}
