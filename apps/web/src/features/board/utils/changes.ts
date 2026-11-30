// A work item's changes, from what its agents' tool calls said they changed:
// each call's diffs (a file's text before and after), file by file, as line
// diffs. A call's later updates replace its diff of a file, as the agent's
// own tool calls keep them.
import type {SessionEvent} from '@/lib/api';

export interface DiffLine {
  kind: 'add' | 'remove' | 'context';
  text: string;
}

export interface DiffHunk {
  /** Its `@@` line. */
  header: string;
  lines: DiffLine[];
}

export interface ChangedFile {
  /** Its path, from the task's worktree when it is in it. */
  path: string;
  added: number;
  removed: number;
  hunks: DiffHunk[];
}

type Data = Record<string, unknown>;

interface Edit {
  path: string;
  oldText: string | null;
  newText: string;
  /** The line it starts at, when the agent said. */
  line: number | null;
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

/** The path from `root`, with forward slashes, when it is under it. */
function relative(path: string, root: string | null): string {
  const slashed = path.replace(/\\/g, '/');
  if (root === null) return slashed;
  const base = root.replace(/\\/g, '/').replace(/\/$/, '');
  return slashed.toLowerCase().startsWith(`${base.toLowerCase()}/`)
    ? slashed.slice(base.length + 1)
    : slashed;
}

/** Each tool call's edits, in the order the calls began, latest per path. */
function editsOf(events: readonly SessionEvent[]): Edit[] {
  const calls = new Map<string, Map<string, Edit>>();
  for (const event of events) {
    if (event.type !== 'tool_call' && event.type !== 'tool_update') continue;
    const data = (event.data ?? {}) as Data;
    const id = typeof data['toolCallId'] === 'string' ? data['toolCallId'] : '';
    const content = Array.isArray(data['content']) ? data['content'] : [];
    const locations = Array.isArray(data['locations']) ? data['locations'] : [];
    const lineAt = (path: string): number | null => {
      const at = locations
        .map(l => (l ?? {}) as Data)
        .find(l => l['path'] === path)?.['line'];
      return typeof at === 'number' ? at : null;
    };
    const edits = calls.get(id) ?? new Map<string, Edit>();
    calls.set(id, edits);
    for (const part of content) {
      const item = (part ?? {}) as Data;
      if (item['type'] !== 'diff' || typeof item['path'] !== 'string') {
        continue;
      }
      const path = item['path'];
      const oldText = item['oldText'];
      edits.set(path, {
        path,
        oldText: typeof oldText === 'string' ? oldText : null,
        newText: typeof item['newText'] === 'string' ? item['newText'] : '',
        line: lineAt(path) ?? edits.get(path)?.line ?? null,
      });
    }
  }
  return [...calls.values()].flatMap(edits => [...edits.values()]);
}

/** An edit's `@@` line: where it is when the agent said, else which edit it is. */
function headerOf(edit: Edit, lines: DiffLine[], at: number): string {
  if (edit.oldText === null) return '@@ new file @@';
  if (edit.line === null) return `@@ edit ${at} @@`;
  const before = lines.filter(l => l.kind !== 'add').length;
  const after = lines.filter(l => l.kind !== 'remove').length;
  return `@@ -${edit.line},${before} +${edit.line},${after} @@`;
}

/**
 * The files the work item's agents changed, in the order first changed,
 * each with the lines added and removed over all its edits, and a hunk per
 * edit. Paths are from `root`, the task's worktree, when under it.
 */
export function changesOf(
  events: readonly SessionEvent[],
  root: string | null = null,
): ChangedFile[] {
  const files = new Map<string, ChangedFile>();
  for (const edit of editsOf(events)) {
    const path = relative(edit.path, root);
    const file = files.get(path) ?? {path, added: 0, removed: 0, hunks: []};
    files.set(path, file);
    const lines = diffLines(edit.oldText ?? '', edit.newText);
    if (!lines.some(l => l.kind !== 'context')) continue;
    file.added += lines.filter(l => l.kind === 'add').length;
    file.removed += lines.filter(l => l.kind === 'remove').length;
    const header = headerOf(edit, lines, file.hunks.length + 1);
    // Two edits at the same place each keep their own hunk.
    const taken = file.hunks.some(h => h.header === header);
    file.hunks.push({
      header: taken ? `${header} (${file.hunks.length + 1})` : header,
      lines,
    });
  }
  return [...files.values()].filter(f => f.hunks.length > 0);
}

/** The lines added and removed over all the files. */
export function totalOf(files: readonly ChangedFile[]): {
  added: number;
  removed: number;
} {
  return {
    added: files.reduce((sum, f) => sum + f.added, 0),
    removed: files.reduce((sum, f) => sum + f.removed, 0),
  };
}
