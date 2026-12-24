// How a task relates to the others of its project: the ones it tags, that
// change the same code, or that are about the same.
import type {ScopeRow} from '@tukod/infra-db';
import type {TaskState} from './task-state';

/** What a task is related by. */
export type Relatable = Pick<
  TaskState,
  'id' | 'number' | 'key' | 'status' | 'overview' | 'scope' | 'leftOut'
> & {
  /** The names of the labels its work items have. */
  labels: readonly string[];
};

/** Another task, and why it is related. */
export interface Relation {
  id: string;
  /** The strongest reason, in words, like `Both change sign-in/`. */
  why: string;
}

/** A task's key after a `#`, as in `after #TUK-9`. */
const TAG =
  /(?<![\p{L}\p{N}#/])#([a-z][a-z0-9]*-[1-9][0-9]*)(?![\p{L}\p{N}])/giu;

/** The keys of the tasks a text tags, like TUK-9 for `after #TUK-9`. */
export function taggedIn(text: string): string[] {
  return [
    ...new Set(Array.from(text.matchAll(TAG), ([, key]) => key!.toUpperCase())),
  ];
}

/** Where a task's plan tags another, in words, or `null`. */
function tagsIn(task: Relatable, key: string): string | null {
  if (taggedIn(task.overview).includes(key)) return 'overview';
  const words = [
    task.leftOut,
    ...task.scope.flatMap(r => [r.changes, r.notes]),
  ];
  return words.some(text => taggedIn(text).includes(key)) ? 'scope' : null;
}

/** A folder or file as it is compared: `./Auth/` is `auth`. */
const pathOf = (module: string) =>
  module
    .trim()
    .toLowerCase()
    .replaceAll('\\', '/')
    .replace(/^(\.?\/)+/, '')
    .replace(/\/+$/, '');

/** Whether the path is in the folder, or is it. */
const isIn = (path: string, folder: string) =>
  path === folder || path.startsWith(`${folder}/`);

/** The folders and files both change, each as the wider of the two says it. */
function bothChange(
  mine: readonly ScopeRow[],
  theirs: readonly ScopeRow[],
): string[] {
  const both = mine.flatMap(a =>
    theirs.flatMap(b => {
      if (a.scope.toLowerCase() !== b.scope.toLowerCase()) return [];
      const [one, other] = [pathOf(a.module), pathOf(b.module)];
      if (one === '' || other === '') return [];
      if (isIn(other, one)) return a.module;
      return isIn(one, other) ? b.module : [];
    }),
  );
  return [...new Map(both.map(module => [pathOf(module), module])).values()];
}

/** `a`, `a and b`, or `a, b and 2 more`. */
function listed(names: readonly string[]): string {
  if (names.length <= 2) return names.join(' and ');
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
}

/** Work on it isn't over. */
const isOpen = ({status}: Relatable) =>
  status === 'planning' || status === 'in_progress';

/**
 * The tasks related to this one, the strongest first: one of the two tags
 * the other, then those that change the same code, then those about the
 * same. Only open ones are compared; one that is over has to be tagged. A
 * label more than half the tasks have says nothing.
 */
export function relatedTo(
  task: Relatable,
  all: readonly Relatable[],
): Relation[] {
  const others = all.filter(other => other.id !== task.id);
  const having = (label: string) =>
    all.filter(other => other.labels.includes(label)).length;
  const telling = task.labels.filter(label => having(label) * 2 <= all.length);
  return others
    .flatMap(other => {
      const found = relation(task, other, telling);
      return found === null ? [] : {...found, other};
    })
    .toSorted(
      (a, b) =>
        a.rank - b.rank || b.count - a.count || b.other.number - a.other.number,
    )
    .map(({other, why}) => ({id: other.id, why}));
}

function relation(
  task: Relatable,
  other: Relatable,
  labels: readonly string[],
): {rank: number; count: number; why: string} | null {
  const tagged = tagsIn(task, other.key);
  if (tagged !== null)
    return {rank: 0, count: 2, why: `Tagged in the ${tagged}`};
  const tags = tagsIn(other, task.key);
  if (tags !== null)
    return {rank: 0, count: 1, why: `Tags this in its ${tags}`};
  if (!isOpen(other)) return null;
  const places = bothChange(task.scope, other.scope);
  if (places.length > 0) {
    return {
      rank: 1,
      count: places.length,
      why: `Both change ${listed(places)}`,
    };
  }
  const shared = labels.filter(label => other.labels.includes(label));
  if (shared.length === 0) return null;
  return {rank: 2, count: shared.length, why: `Both about ${listed(shared)}`};
}
