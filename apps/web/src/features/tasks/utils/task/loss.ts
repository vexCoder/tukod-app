// What archiving or deleting a task now would lose or cut short, in words.
import type {WouldLose} from '@/lib/api';

/** A piece of a sentence: words, or a commit's short hash. */
export type LossPart = string | {commit: string};

/** Beyond this many, commits are only counted. */
const NAMED = 3;

/** What goes before the one at `at`, in a list like `a, b and c`. */
const joint = (at: number, count: number): string =>
  at === 0 ? '' : at === count - 1 ? ' and ' : ', ';

/** What in its folder no branch has, like `2 files aren’t committed. They’d be lost.` `null` for nothing. */
export function lossOf({
  uncommitted,
  commitsOnNoBranch: commits,
}: Pick<WouldLose, 'uncommitted' | 'commitsOnNoBranch'>): LossPart[] | null {
  const files = uncommitted.length;
  const count = files + commits.length;
  if (count === 0) return null;
  const said: LossPart[][] = [];
  if (files > 0) {
    said.push([
      files === 1
        ? '1 file isn’t committed'
        : `${files} files aren’t committed`,
    ]);
  }
  if (commits.length > NAMED) {
    said.push([`${commits.length} commits are on no branch`]);
  } else if (commits.length > 0) {
    said.push([
      // It starts the sentence when no file does.
      `${files > 0 ? 'commit' : 'Commit'}${commits.length === 1 ? ' ' : 's '}`,
      ...commits.flatMap((hash, at): LossPart[] => [
        joint(at, commits.length),
        {commit: hash.slice(0, 7)},
      ]),
      commits.length === 1 ? ' is on no branch' : ' are on no branch',
    ]);
  }
  return [
    ...(said[0] ?? []),
    ...(said[1] ? [', and ', ...said[1]] : []),
    count === 1 ? '. It’d be lost.' : '. They’d be lost.',
  ];
}

/** Which agents are cut short, like `Build is still working. It stops first.` `null` for none. */
export function workingWords(names: readonly string[]): string | null {
  if (names.length === 0) return null;
  const who = names.map((name, at) => joint(at, names.length) + name).join('');
  return names.length === 1
    ? `${who} is still working. It stops first.`
    : `${who} are still working. They stop first.`;
}
