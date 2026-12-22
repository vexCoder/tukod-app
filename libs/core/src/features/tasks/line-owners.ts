import type {FileChange, Git, HistoryCommit, LineRange} from '@tukod/infra-git';

/** A run of changed lines, and who changed them, in the order given. */
export interface OwnedLines<T> extends LineRange {
  owners: T[];
}

/** A file of a task's diff, and which work items changed what in it. */
export interface OwnedFile<T> {
  /** Where it is now, or was if it's gone. */
  path: string;
  /** Everyone who changed it. */
  owners: T[];
  /** Its new lines that a work item added or changed. */
  added: Array<OwnedLines<T>>;
  /** Its old lines that a work item deleted or changed. */
  deleted: Array<OwnedLines<T>>;
}

/** How many files are looked at at once: each is a few runs of git. */
const AT_ONCE = 6;

/**
 * Who changed each part of what changed from `from` to `to`, two commits
 * with a straight line of others between them. `ownerOf` says whose a commit
 * is, `null` for nobody's. A line several changed is each of theirs. Code
 * that only moved, or whose spacing changed, stays its author's; when it has
 * none, it is whoever moved it.
 */
export async function lineOwners<T>(
  git: Pick<Git, 'fileChanges' | 'history' | 'blame' | 'lastSeen'>,
  repo: string,
  {
    from,
    to,
    ownerOf,
    order,
  }: {
    from: string;
    to: string;
    ownerOf: (commit: HistoryCommit) => T | null;
    /** Everyone, in the order they are listed. */
    order: readonly T[];
  },
): Promise<Array<OwnedFile<T>>> {
  const [files, history] = await Promise.all([
    git.fileChanges(repo, from, to),
    git.history(repo, from, to),
  ]);
  const owner = new Map(history.map(c => [c.commit, ownerOf(c)]));
  // Who deleted a line is whose commit comes after the last one that had it.
  const after = new Map(
    [from, ...history.map(c => c.commit)].map((commit, at) => [
      commit,
      history[at] ? (owner.get(history[at].commit) ?? null) : null,
    ]),
  );
  const sorted = (owners: Iterable<T>) => {
    const set = new Set(owners);
    return order.filter(o => set.has(o));
  };

  const ownersIn = async (file: FileChange): Promise<OwnedFile<T>> => {
    const touched = new Set(touchedBy(history, file.path, ownerOf));
    const added = new Map<number, Set<T>>();
    const deleted = new Map<number, Set<T>>();
    const give = (lines: Map<number, Set<T>>, line: number, who: T) => {
      lines.set(line, (lines.get(line) ?? new Set()).add(who));
    };

    if (file.added.length > 0) {
      const at = {from, to, path: file.path};
      const last = await git.blame(repo, at);
      const wanted = linesIn(file.added);
      const everyone = new Set(touched);
      for (const line of wanted) {
        const who = owner.get(last[line - 1] ?? '') ?? null;
        if (who !== null) everyone.add(who);
      }
      for (const who of everyone) {
        const others = history
          .filter(c => owner.get(c.commit) !== who)
          .map(c => c.commit);
        const lines =
          others.length === 0 ? last : await git.blame(repo, at, others);
        for (const line of wanted) {
          if (owner.get(lines[line - 1] ?? '') === who) give(added, line, who);
        }
      }
      if (wanted.some(line => !added.has(line))) {
        const exact = await git.blame(repo, {...at, exact: true});
        for (const line of wanted) {
          if (added.has(line)) continue;
          const who = owner.get(exact[line - 1] ?? '') ?? null;
          if (who !== null) give(added, line, who);
        }
      }
    }

    if (file.deleted.length > 0) {
      const at = {from, to, path: file.previousPath ?? file.path};
      const wanted = linesIn(file.deleted);
      const read = async (exact: boolean) => {
        const seen = await git.lastSeen(repo, {...at, exact});
        for (const line of wanted) {
          if (deleted.has(line)) continue;
          const who = after.get(seen[line - 1] ?? '') ?? null;
          if (who !== null) give(deleted, line, who);
        }
      };
      await read(false);
      if (wanted.some(line => !deleted.has(line))) await read(true);
    }

    const owners = new Set(
      [...added.values(), ...deleted.values()].flatMap(set => [...set]),
    );
    return {
      path: file.path,
      // A file with no lines to tell by, like a picture, or one only moved,
      // is everyone's who touched it.
      owners: sorted(owners.size > 0 ? owners : touched),
      added: rangesOf(added, sorted),
      deleted: rangesOf(deleted, sorted),
    };
  };

  const out: Array<OwnedFile<T>> = [];
  for (let at = 0; at < files.length; at += AT_ONCE) {
    out.push(
      ...(await Promise.all(files.slice(at, at + AT_ONCE).map(ownersIn))),
    );
  }
  return out;
}

/** Whose commits touched the file, followed back through its moves. */
function touchedBy<T>(
  history: HistoryCommit[],
  path: string,
  ownerOf: (commit: HistoryCommit) => T | null,
): T[] {
  let at = path;
  const owners: T[] = [];
  for (const commit of history.toReversed()) {
    const change = commit.files.find(f => f.path === at);
    if (!change) continue;
    const who = ownerOf(commit);
    if (who !== null) owners.push(who);
    at = change.previousPath ?? at;
  }
  return owners;
}

function linesIn(ranges: LineRange[]): number[] {
  return ranges.flatMap(({from, to}) =>
    Array.from({length: to - from + 1}, (_, at) => from + at),
  );
}

/** Lines next to each other with the same owners, as one run. */
function rangesOf<T>(
  lines: Map<number, Set<T>>,
  sorted: (owners: Iterable<T>) => T[],
): Array<OwnedLines<T>> {
  const ranges: Array<OwnedLines<T>> = [];
  for (const line of [...lines.keys()].sort((a, b) => a - b)) {
    const owners = sorted(lines.get(line) ?? []);
    const last = ranges.at(-1);
    const same =
      last?.to === line - 1 &&
      last.owners.length === owners.length &&
      last.owners.every((o, at) => o === owners[at]);
    if (last && same) last.to = line;
    else ranges.push({from: line, to: line, owners});
  }
  return ranges;
}
