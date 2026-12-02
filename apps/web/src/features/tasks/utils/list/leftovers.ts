// What approving a task would lose, in words: its folders are deleted, and
// with them changes that are nowhere else. The approval's dialog lists them
// before Approve anyway.
import type {ApproveResult} from '@/lib/api';

/** One kind of thing that would be lost, with its files when it has them. */
export interface LeftoverGroup {
  /** Which kind it is. */
  key: string;
  /** What it is, in a line. */
  title: string;
  /** The files, as paths. */
  files: string[];
}

/**
 * What would be lost, by kind: changes in the combined folder that the
 * project's folder doesn't have, commits no branch has, then each work
 * item's changes never sent to the combined folder, by number. None when
 * nothing would be.
 */
export function leftoverGroups(
  leftovers: ApproveResult['leftovers'],
): LeftoverGroup[] {
  const groups: LeftoverGroup[] = [];
  if (leftovers.uncommitted.length > 0) {
    groups.push({
      key: 'uncommitted',
      title: 'Changes in the combined folder that your folder doesn’t have',
      files: [...leftovers.uncommitted],
    });
  }
  const commits = leftovers.commitsOnNoBranch;
  if (commits > 0) {
    groups.push({
      key: 'commits',
      title: `${commits} ${commits === 1 ? 'commit' : 'commits'} no branch has`,
      files: [],
    });
  }
  for (const item of [...leftovers.unsent].sort(
    (a, b) => a.number - b.number,
  )) {
    groups.push({
      key: `W${item.number}`,
      title: `W${item.number}’s changes, never sent to the combined folder`,
      files: [...item.files],
    });
  }
  return groups;
}
