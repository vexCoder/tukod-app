// What was found, in the palette's sections: which kind goes in which, in
// what order, and how many show.
import type {Found} from '@/lib/api';

export type FoundSection = 'tasks' | 'projects' | 'workflows';

const KINDS: Record<FoundSection, ReadonlyArray<Found['kind']>> = {
  tasks: [
    'task',
    'question',
    'work_item',
    'goal',
    'milestone',
    'test_case',
    'activity',
  ],
  projects: ['project', 'chat', 'fact', 'label', 'env', 'file'],
  workflows: ['workflow', 'agent'],
};

/** How many of a section show until the rest is asked for. */
export const SHOWN = 6;

/**
 * What was found of one section, the best first: those with the words in
 * what they are called, then those of the project the person is in, then by
 * kind, each kind as it was found.
 */
export function foundOf(
  section: FoundSection,
  found: readonly Found[],
  projectId: string | null,
): Found[] {
  const kinds = KINDS[section];
  const rank = ({kind, passage, project}: Found) =>
    (passage === null ? 0 : 100) +
    (project === null || project.id === projectId ? 0 : 50) +
    kinds.indexOf(kind);
  return found
    .filter(({kind}) => kinds.includes(kind))
    .toSorted((a, b) => rank(a) - rank(b));
}

/** The first of them, and how many more there are, until all are asked for. */
export function shownOf<T>(
  all: readonly T[],
  asked: boolean,
): {shown: readonly T[]; more: number} {
  if (asked || all.length <= SHOWN) return {shown: all, more: 0};
  return {shown: all.slice(0, SHOWN), more: all.length - SHOWN};
}
