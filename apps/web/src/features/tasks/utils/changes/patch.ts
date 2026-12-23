// A unified diff as git prints it, read into its files, hunks and lines:
// what the Changes page shows of a folder's snapshots. Each file says how it
// changed from git's own headers (new, deleted, renamed or modified), whether
// it is binary, and how many lines it adds and removes; each line its number
// in the file before and after. A binary file's sizes come with the diff,
// apart from its patch.

/** How a file changed, from git's headers. */
export type FileStatus = 'added' | 'modified' | 'deleted' | 'renamed';

export type LineKind = 'add' | 'remove' | 'context';

export interface PatchLine {
  kind: LineKind;
  /** The line itself, without its sign. */
  text: string;
  /** Its number in the file before; `null` for an added line. */
  oldNumber: number | null;
  /** Its number in the file after; `null` for a removed line. */
  newNumber: number | null;
  /** The file it is in ends with it, with no newline after it. */
  noNewline: boolean;
  /** The work items that changed it, by number, once known. */
  owners?: number[];
}

export interface PatchHunk {
  /** Its `@@` line, as git printed it. */
  header: string;
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  lines: PatchLine[];
}

/**
 * A binary file's sizes in bytes, before and after: `null` where it wasn't
 * there, or isn't known. The patch doesn't say them; the diff's binaries do.
 */
export interface BinarySizes {
  oldSize: number | null;
  newSize: number | null;
}

export interface PatchFile {
  /** Where it is now, or was, for a deleted file. */
  path: string;
  /** Where it was before it was renamed; `null` unless it was. */
  oldPath: string | null;
  status: FileStatus;
  /** A binary file has no lines to show, only its sizes. `null` for text. */
  binary: BinarySizes | null;
  /** Its mode, before and after, like `100644` to `100755`, if that changed. */
  mode: {from: string; to: string} | null;
  added: number;
  removed: number;
  hunks: PatchHunk[];
  /**
   * The blobs git keeps its text in, before and after: `null` where it isn't
   * there, or none of it changed.
   */
  blobs: {before: string | null; after: string | null};
  /** The same while its diff is, and another once it changes. */
  fingerprint: string;
}

const INDEX = /^index ([0-9a-f]+)\.\.([0-9a-f]+)/;
const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;
const ESCAPES: Record<string, number> = {
  a: 7,
  b: 8,
  t: 9,
  n: 10,
  v: 11,
  f: 12,
  r: 13,
  '"': 34,
  '\\': 92,
};

/**
 * A quoted name as git writes one, in C's way: `"a/tab\there"`. Its octal
 * escapes are bytes of UTF-8. Resolves with the name and what follows it.
 */
function unquote(text: string): {name: string; rest: string} {
  const bytes: number[] = [];
  let i = 1;
  for (; i < text.length && text[i] !== '"'; i += 1) {
    const char = text[i]!;
    if (char !== '\\') {
      bytes.push(...new TextEncoder().encode(char));
      continue;
    }
    const next = text[i + 1] ?? '';
    const octal = /^[0-7]{3}/.exec(text.slice(i + 1));
    if (octal) {
      bytes.push(Number.parseInt(octal[0], 8));
      i += 3;
    } else {
      bytes.push(ESCAPES[next] ?? next.charCodeAt(0));
      i += 1;
    }
  }
  return {
    name: new TextDecoder().decode(new Uint8Array(bytes)),
    rest: text.slice(i + 1),
  };
}

/** A name from a header line: quoted or not, with one trailing tab dropped. */
function nameOf(text: string): string {
  if (text.startsWith('"')) return unquote(text).name;
  return text.replace(/\t$/, '');
}

/** The name without its `a/` or `b/`, when the diff has them. */
function strip(name: string, prefixed: boolean): string {
  return prefixed && /^[ab]\//.test(name) ? name.slice(2) : name;
}

/**
 * The two names on a `diff --git` line. Unquoted names can hold spaces, so
 * when both are the same, as they are unless it was renamed, they are split
 * where they match; otherwise at the second name's `b/`.
 */
function namesOnDiffLine(
  rest: string,
  prefixed: boolean,
): {from: string; to: string} {
  if (rest.startsWith('"')) {
    const first = unquote(rest);
    return {
      from: strip(first.name, prefixed),
      to: strip(nameOf(first.rest.trimStart()), prefixed),
    };
  }
  const gap = prefixed ? 5 : 1;
  const length = (rest.length - gap) / 2;
  if (Number.isInteger(length)) {
    const from = rest.slice(0, length + (prefixed ? 2 : 0));
    const to = rest.slice(length + gap - (prefixed ? 2 : 0));
    if (strip(from, prefixed) === strip(to, prefixed)) {
      return {from: strip(from, prefixed), to: strip(to, prefixed)};
    }
  }
  const quoted = rest.indexOf(prefixed ? ' "b/' : ' "');
  const at = quoted >= 0 ? quoted : rest.lastIndexOf(prefixed ? ' b/' : ' ');
  return {
    from: strip(rest.slice(0, at), prefixed),
    to: strip(nameOf(rest.slice(at + 1)), prefixed),
  };
}

/** FNV-1a over the text, as eight hex digits. */
function fingerprintOf(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/** One file's part of the diff, from its `diff --git` line to the next. */
function fileOf(section: readonly string[]): PatchFile {
  const rest = section[0]!.slice('diff --git '.length);
  const prefixed = rest.startsWith('a/') || rest.startsWith('"a/');
  const named = namesOnDiffLine(rest, prefixed);
  let status: FileStatus = 'modified';
  let renamedFrom: string | null = null;
  let renamedTo: string | null = null;
  let minus: string | null = null;
  let plus: string | null = null;
  let oldMode: string | null = null;
  let newMode: string | null = null;
  let binary: BinarySizes | null = null;
  let blobs: PatchFile['blobs'] = {before: null, after: null};
  const hunks: PatchHunk[] = [];

  let i = 1;
  for (; i < section.length; i += 1) {
    const line = section[i]!;
    if (line.startsWith('@@')) break;
    if (line.startsWith('new file mode ')) status = 'added';
    else if (line.startsWith('deleted file mode ')) status = 'deleted';
    else if (line.startsWith('old mode ')) oldMode = line.slice(9);
    else if (line.startsWith('new mode ')) newMode = line.slice(9);
    else if (line.startsWith('rename from ')) {
      renamedFrom = nameOf(line.slice(12));
    } else if (line.startsWith('rename to ')) {
      renamedTo = nameOf(line.slice(10));
    } else if (line.startsWith('copy to ')) {
      // A copy is a new file, made from another.
      status = 'added';
      renamedTo = nameOf(line.slice(8));
    } else if (line.startsWith('--- ')) minus = nameOf(line.slice(4));
    else if (line.startsWith('+++ ')) plus = nameOf(line.slice(4));
    else if (line.startsWith('index ')) {
      // All zeros is no blob.
      const [before, after] = (INDEX.exec(line)?.slice(1) ?? []).map(blob =>
        /^0+$/.test(blob) ? null : blob,
      );
      blobs = {before: before ?? null, after: after ?? null};
    } else if (line.startsWith('Binary files '))
      binary = {oldSize: null, newSize: null};
    else if (line === 'GIT binary patch') {
      binary = {oldSize: null, newSize: null};
      break;
    }
  }

  while (i < section.length && binary === null) {
    const head = HUNK.exec(section[i]!);
    i += 1;
    if (!head) continue;
    let old = Number(head[1]);
    let now = Number(head[3]);
    const hunk: PatchHunk = {
      header: section[i - 1]!,
      oldStart: old,
      oldCount: head[2] === undefined ? 1 : Number(head[2]),
      newStart: now,
      newCount: head[4] === undefined ? 1 : Number(head[4]),
      lines: [],
    };
    let oldLeft = hunk.oldCount;
    let newLeft = hunk.newCount;
    const markLast = () => {
      const last = hunk.lines.at(-1);
      if (last) last.noNewline = true;
    };
    while (i < section.length && (oldLeft > 0 || newLeft > 0)) {
      const line = section[i]!;
      const sign = line[0] ?? ' ';
      const text = line.slice(1).replace(/\r$/, '');
      if (sign === '\\') markLast();
      else if (sign === ' ') {
        hunk.lines.push({
          kind: 'context',
          text,
          oldNumber: old++,
          newNumber: now++,
          noNewline: false,
        });
        oldLeft -= 1;
        newLeft -= 1;
      } else if (sign === '+') {
        hunk.lines.push({
          kind: 'add',
          text,
          oldNumber: null,
          newNumber: now++,
          noNewline: false,
        });
        newLeft -= 1;
      } else if (sign === '-') {
        hunk.lines.push({
          kind: 'remove',
          text,
          oldNumber: old++,
          newNumber: null,
          noNewline: false,
        });
        oldLeft -= 1;
      } else break;
      i += 1;
    }
    // The file's last line, with no newline after it.
    if (section[i]?.startsWith('\\')) {
      markLast();
      i += 1;
    }
    hunks.push(hunk);
  }

  const fromHeader = (name: string | null) =>
    name === null || name === '/dev/null' ? null : strip(name, prefixed);
  const path =
    renamedTo ??
    fromHeader(plus) ??
    fromHeader(minus) ??
    (status === 'deleted' ? named.from : named.to);
  if (renamedFrom !== null && status === 'modified') status = 'renamed';
  const lines = hunks.flatMap(h => h.lines);
  return {
    path,
    oldPath: status === 'renamed' ? renamedFrom : null,
    status,
    binary,
    mode:
      oldMode !== null && newMode !== null
        ? {from: oldMode, to: newMode}
        : null,
    added: lines.filter(l => l.kind === 'add').length,
    removed: lines.filter(l => l.kind === 'remove').length,
    hunks,
    blobs,
    fingerprint: fingerprintOf(section.join('\n')),
  };
}

/**
 * The files of a unified diff from `git diff`, in its order: none for an
 * empty one. Anything before its first `diff --git` line is left out.
 */
export function parsePatch(patch: string): PatchFile[] {
  const lines = patch.split('\n');
  const files: PatchFile[] = [];
  let start = -1;
  for (let i = 0; i <= lines.length; i += 1) {
    const line = lines[i];
    if (line !== undefined && !line.startsWith('diff --git ')) continue;
    if (start >= 0) files.push(fileOf(lines.slice(start, i)));
    start = i;
  }
  return files;
}

/** How many files, and the lines they add and remove all together. */
export function totalOf(files: readonly PatchFile[]): {
  files: number;
  added: number;
  removed: number;
} {
  return {
    files: files.length,
    added: files.reduce((sum, f) => sum + f.added, 0),
    removed: files.reduce((sum, f) => sum + f.removed, 0),
  };
}

/** A binary file the diff changes, with its sizes in bytes: `null` where it isn't there. */
export interface BinaryFile {
  path: string;
  before: number | null;
  after: number | null;
}

/**
 * The files with their binary ones' sizes, from the diff's binaries by
 * path: its size before at where it was, and after at where it is now, so
 * a renamed one has both. A text file, and a binary one the binaries don't
 * name, stay as they are.
 */
export function withSizes(
  files: readonly PatchFile[],
  binaries: readonly BinaryFile[],
): PatchFile[] {
  const byPath = new Map(binaries.map(b => [b.path, b]));
  return files.map(file => {
    if (file.binary === null) return file;
    const before = byPath.get(file.oldPath ?? file.path)?.before ?? null;
    const after = byPath.get(file.path)?.after ?? null;
    if (before === null && after === null) return file;
    return {...file, binary: {oldSize: before, newSize: after}};
  });
}
