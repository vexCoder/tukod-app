// A work item's changes, from what its agents' tool calls said they changed:
// each call's diffs (a file's text before and after), file by file, as line
// diffs. A call's later updates replace its diffs of a file, as the agent's
// own tool calls keep them. Once an edit is done, Claude Code's adapter sends
// one diff per changed region, each with where it starts; a call that failed
// changed nothing.
import type {SessionEvent} from '@/lib/api';
import {type DiffLine, diffLines} from '@/utils/session-feed/diff';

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
  /** The line it starts at in the file before, when the agent said. */
  oldLine: number | null;
  /** The line it starts at in the file after, when the agent said. */
  newLine: number | null;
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

/** A finite number, or null. */
const numberOr = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

/**
 * Where each region of a finished edit starts, before and after, from the
 * tool's own response that the adapter passes on: its `structuredPatch`.
 * None for anything else.
 */
function startsOf(data: Data): Map<string, Array<{old: number; new: number}>> {
  const meta = (data['_meta'] ?? {}) as Data;
  const claude = (meta['claudeCode'] ?? {}) as Data;
  const response = (claude['toolResponse'] ?? {}) as Data;
  const path = response['filePath'];
  const hunks = response['structuredPatch'];
  if (typeof path !== 'string' || !Array.isArray(hunks)) return new Map();
  return new Map([
    [
      path,
      hunks.flatMap(hunk => {
        const old = numberOr(((hunk ?? {}) as Data)['oldStart']);
        const now = numberOr(((hunk ?? {}) as Data)['newStart']);
        return old === null || now === null ? [] : [{old, new: now}];
      }),
    ],
  ]);
}

/**
 * Each tool call's edits, in the order the calls began, leaving out the
 * calls that failed. A call's latest diffs of a file replace its earlier
 * ones; each diff of a file takes the file's location and start of the same
 * rank, as the adapter sends one of each per region.
 */
function editsOf(events: readonly SessionEvent[]): Edit[] {
  const calls = new Map<string, {failed: boolean; edits: Edit[]}>();
  for (const event of events) {
    if (event.type !== 'tool_call' && event.type !== 'tool_update') continue;
    const data = (event.data ?? {}) as Data;
    const id = typeof data['toolCallId'] === 'string' ? data['toolCallId'] : '';
    const call = calls.get(id) ?? {failed: false, edits: []};
    calls.set(id, call);
    if (data['status'] === 'failed') call.failed = true;
    const diffs = (Array.isArray(data['content']) ? data['content'] : [])
      .map(part => (part ?? {}) as Data)
      .filter(
        part => part['type'] === 'diff' && typeof part['path'] === 'string',
      );
    if (diffs.length === 0) continue;
    const locations = (
      Array.isArray(data['locations']) ? data['locations'] : []
    ).map(l => (l ?? {}) as Data);
    const starts = startsOf(data);
    const rank = new Map<string, number>();
    const next = diffs.map((part): Edit => {
      const path = part['path'] as string;
      const at = rank.get(path) ?? 0;
      rank.set(path, at + 1);
      const lines = locations
        .filter(l => l['path'] === path)
        .flatMap(l => numberOr(l['line']) ?? []);
      const start = starts.get(path)?.[at];
      // An update that says no line keeps the line said before.
      const before = call.edits.filter(e => e.path === path)[at];
      const newLine = start?.new ?? lines[at] ?? before?.newLine ?? null;
      const oldText = part['oldText'];
      return {
        path,
        oldText: typeof oldText === 'string' ? oldText : null,
        newText: typeof part['newText'] === 'string' ? part['newText'] : '',
        oldLine: start?.old ?? before?.oldLine ?? newLine,
        newLine,
      };
    });
    const paths = new Set(next.map(e => e.path));
    call.edits = [...call.edits.filter(e => !paths.has(e.path)), ...next];
  }
  return [...calls.values()].flatMap(call => (call.failed ? [] : call.edits));
}

/**
 * An edit's `@@` line: where it is, so its lines are numbered. A new file
 * starts at its first line; an edit is where the agent said, else only which
 * edit it is, unnumbered, as while the edit is still being made.
 */
function headerOf(edit: Edit, lines: DiffLine[], at: number): string {
  const after = lines.filter(l => l.kind !== 'remove').length;
  if (edit.newLine === null) {
    return edit.oldText === null
      ? `@@ -0,0 +1,${after} @@`
      : `@@ edit ${at} @@`;
  }
  const before = lines.filter(l => l.kind !== 'add').length;
  return `@@ -${edit.oldLine ?? edit.newLine},${before} +${edit.newLine},${after} @@`;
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
