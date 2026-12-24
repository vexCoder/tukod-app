// The parts of a task as a `#` lists them: each by its number, like S1 for a
// place in its scope, Q2 for a question, W3 for a work item or C1 for a comment
// on its changes.
import type {
  CodeComment,
  Goal,
  Milestone,
  Question,
  Task,
  WorkItem,
} from '@/lib/api';
import {linesOf} from '../changes/notes';
import {saidOf} from './questions';
import type {PlanTab} from './tabs';

/** What a part is, and where it is at, for its mark. */
export type PartState =
  | {kind: 'place'; impact: Task['scope'][number]['impact']}
  | {kind: 'question'; answered: boolean}
  | {kind: 'goal'}
  | {kind: 'item'; status: WorkItem['status']}
  | {kind: 'milestone'}
  | {kind: 'comment'; done: boolean};

/** One part of a task. */
export interface PlanPart {
  /** Its number after its kind's letter, like S1. */
  key: string;
  /** What names it in a list. */
  name: string;
  /** Its name in full. */
  title: string;
  /** More of it, like a question's answer. Empty when there is none. */
  about: string;
  state: PartState;
}

export interface PlanParts {
  scope: Task['scope'];
  questions: readonly Question[];
  goals: ReadonlyArray<Pick<Goal, 'number' | 'text' | 'description'>>;
  items: ReadonlyArray<
    Pick<WorkItem, 'number' | 'title' | 'description' | 'status'>
  >;
  milestones: ReadonlyArray<
    Pick<Milestone, 'number' | 'title' | 'description'>
  >;
  comments: ReadonlyArray<
    Pick<CodeComment, 'number' | 'path' | 'place' | 'text' | 'outcome'>
  >;
}

/** The last of a path, which says the most: `users.ts` of `src/api/users.ts`, `api/` of `src/api/`. */
const lastOf = (path: string) => /[^\\/]+[\\/]*$/.exec(path)?.[0] ?? path;

const byNumber = <P extends {number: number}>(parts: readonly P[]) =>
  parts.toSorted((a, b) => a.number - b.number);

/** Every part, kind by kind, each kind by number. */
export function partsOf({
  scope,
  questions,
  goals,
  items,
  milestones,
  comments,
}: PlanParts): PlanPart[] {
  return [
    ...byNumber(scope).map(({number, module, changes, impact}): PlanPart => ({
      key: `S${number}`,
      name: lastOf(module),
      title: module,
      about: changes,
      state: {kind: 'place', impact},
    })),
    ...byNumber(questions).map((question): PlanPart => ({
      key: `Q${question.number}`,
      name: question.text,
      title: question.text,
      about:
        question.answeredAt === null ? 'Not answered yet' : saidOf(question),
      state: {kind: 'question', answered: question.answeredAt !== null},
    })),
    ...byNumber(goals).map(({number, text, description}): PlanPart => ({
      key: `G${number}`,
      name: text,
      title: text,
      about: description,
      state: {kind: 'goal'},
    })),
    ...byNumber(items).map(
      ({number, title, description, status}): PlanPart => ({
        key: `W${number}`,
        name: title,
        title,
        // One made from a short comment says the same twice.
        about: description === title ? '' : description,
        state: {kind: 'item', status},
      }),
    ),
    ...byNumber(milestones).map(({number, title, description}): PlanPart => ({
      key: `M${number}`,
      name: title,
      title,
      about: description,
      state: {kind: 'milestone'},
    })),
    ...byNumber(comments).map(
      ({number, path, place, text, outcome}): PlanPart => ({
        key: `C${number}`,
        name: text,
        title: text,
        about: outcome ?? `${lastOf(path)}, ${linesOf(place)}`,
        state: {kind: 'comment', done: outcome !== null},
      }),
    ),
  ];
}

/** Where a part is: a page of its own, a line under a tab of its task's page, or under a line of its changes. */
export type PartPlace =
  | {page: 'scope' | 'items'; number: number}
  | {page: 'changes'}
  | {tab: PlanTab};

export function placeOf(key: string): PartPlace {
  const number = Number(key.slice(1));
  switch (key.charAt(0)) {
    case 'S':
      return {page: 'scope', number};
    case 'W':
      return {page: 'items', number};
    case 'C':
      return {page: 'changes'};
    case 'Q':
      return {tab: 'questions'};
    case 'G':
      return {tab: 'goals'};
    default:
      // Milestones head the work items they hold.
      return {tab: 'items'};
  }
}
