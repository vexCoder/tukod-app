// The parts of a task's plan, each under a tab of its page: what each one's
// count says, and which is open first.
import type {PageTab} from '@tukod/ui';
import type {Goal, Question, Task, TestCase, WorkItem} from '@/lib/api';

const TABS = ['scope', 'questions', 'goals', 'tests', 'items'] as const;
export type PlanTab = (typeof TABS)[number];

/** The tab a page's address names, or `undefined` when it names none. */
export const tabOf = (named: unknown): PlanTab | undefined =>
  TABS.find(tab => tab === named);

export interface Plan {
  scope: Task['scope'];
  questions: ReadonlyArray<Pick<Question, 'answeredAt'>>;
  goals: readonly Goal[];
  tests: ReadonlyArray<Pick<TestCase, 'status'>>;
  items: ReadonlyArray<Pick<WorkItem, 'status'>>;
}

const openOf = (questions: Plan['questions']) =>
  questions.filter(q => q.answeredAt === null).length;

/** How many there are, or nothing for none. */
const count = (all: readonly unknown[]) =>
  all.length > 0 ? {count: String(all.length)} : {};

/** How many are through of how many, like `2/4`, or nothing for none. */
const through = (done: number, of: number) =>
  of > 0 ? {count: `${done}/${of}`} : {};

/** The tabs, left to right, each with its count: open questions are said so, in orange. */
export function planTabs({
  scope,
  questions,
  goals,
  tests,
  items,
}: Plan): Array<PageTab<PlanTab>> {
  const open = openOf(questions);
  return [
    {value: 'scope', label: 'Scope', ...count(scope)},
    {
      value: 'questions',
      label: 'Questions',
      ...(open > 0 ? {count: `${open} open`, waiting: true} : count(questions)),
    },
    {value: 'goals', label: 'Goals', ...count(goals)},
    {
      value: 'tests',
      label: 'Test cases',
      ...through(tests.filter(t => t.status === 'passed').length, tests.length),
    },
    {
      value: 'items',
      label: 'Work items',
      ...through(items.filter(i => i.status === 'done').length, items.length),
    },
  ];
}

/** The tab the page opens on: the questions while one waits on the person. */
export const firstTab = (questions: Plan['questions']): PlanTab =>
  openOf(questions) > 0 ? 'questions' : 'scope';
