// The columns every line of a ticket's plan is set in: its mark, its number,
// then its words. So goals, questions, test cases, milestones and work items
// all line up.

/** Its mark, from the left edge. */
export const MARK_COLUMN = 'flex w-24 shrink-0';

/** Its number, like W2. */
export const NUMBER_COLUMN = 'w-64 shrink-0 font-mono text-small';

/** Anything under its words, in line with them. */
export const UNDER_WORDS = 'pl-88';
