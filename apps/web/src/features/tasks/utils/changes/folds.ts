// Which files open folded on the Changes page, and what the person did to
// each since: collapsed it to its header, or opened a folded one. What they
// did is kept for the task until the file changes again.
import type {PatchFile} from './patch';

/** Files changing more lines than this open folded. */
export const BIG_FILE_LINES = 400;

/** Lockfiles by their whole name, where it isn't one of the patterns below. */
const LOCKFILES = new Set(['go.sum', 'npm-shrinkwrap.json']);

/**
 * Whether a file is made by a tool rather than written: a lockfile, like
 * `pnpm-lock.yaml`, `Cargo.lock` or `bun.lockb`, or a `*.gen.*` file.
 */
export function isGenerated(path: string): boolean {
  const name = (path.split('/').at(-1) ?? path).toLowerCase();
  return (
    LOCKFILES.has(name) ||
    /\.lockb?$/.test(name) ||
    /[.-]lock\.(json|ya?ml)$/.test(name) ||
    name.endsWith('.lockfile') ||
    /\.gen\.[^.]+$/.test(name)
  );
}

/** Why a file opens folded: how many lines it changes, and whether a tool made it. */
export interface Folded {
  lines: number;
  generated: boolean;
}

/**
 * Whether the file opens folded: when it changes more than 400 lines, or a
 * tool made it. A binary file, or one with no lines, has nothing to fold.
 */
export function foldedOf(
  file: Pick<PatchFile, 'path' | 'added' | 'removed' | 'binary' | 'hunks'>,
): Folded | null {
  if (file.binary !== null || file.hunks.length === 0) return null;
  const lines = file.added + file.removed;
  const generated = isGenerated(file.path);
  return lines > BIG_FILE_LINES || generated ? {lines, generated} : null;
}

/** What the person did to a file, and to which version of its diff. */
export interface FoldMemory {
  fingerprint: string;
  /** Folded to its header by its chevron, or opened again. */
  collapsed?: boolean;
  /** A folded file they chose to show the diff of. */
  unfolded?: boolean;
}

/**
 * How a file shows: open or collapsed, and folded or not. What the person
 * did holds while the file is the version they did it to; once it changes,
 * it shows as a new one would, open unless `open` says otherwise.
 */
export function shownAs(
  file: Pick<
    PatchFile,
    'path' | 'added' | 'removed' | 'binary' | 'hunks' | 'fingerprint'
  >,
  memory: FoldMemory | undefined,
  open = true,
): {open: boolean; folded: Folded | null} {
  const kept = memory?.fingerprint === file.fingerprint ? memory : undefined;
  return {
    open: kept?.collapsed === undefined ? open : !kept.collapsed,
    folded: kept?.unfolded ? null : foldedOf(file),
  };
}

/**
 * What to keep once the person does something to a file: added to what
 * they did before while the file is the same version, or afresh once it
 * changed.
 */
export function remembered(
  memory: FoldMemory | undefined,
  fingerprint: string,
  change: Omit<FoldMemory, 'fingerprint'>,
): FoldMemory {
  const kept = memory?.fingerprint === fingerprint ? memory : {fingerprint};
  return {...kept, ...change};
}
