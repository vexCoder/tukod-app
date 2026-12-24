import type {Impact, ScopeRow} from '@tukod/infra-db';
import {z} from 'zod';
import {IncompleteScopeRowError} from './task.errors';

/** How much could break by a change, from the most to the least. */
export const IMPACTS = [
  'high',
  'medium',
  'low',
] as const satisfies readonly Impact[];

/**
 * A place a task changes, as it is given: its notes may be left out, and its
 * number, as of a new one.
 */
export type ScopeRowInput = Omit<ScopeRow, 'number' | 'notes'> & {
  number?: number;
  notes?: string;
};

/**
 * The places a task changes as they are kept: trimmed, those with nothing in
 * them left out, and the ones that could break the most first. Refuses one
 * that doesn't say where it is or what changes there. Each keeps the number
 * it has in `before`, the rows there are, found by the number given or by
 * where it is; a new one gets the next.
 */
export function scopeRows(
  rows: readonly ScopeRowInput[],
  before: readonly ScopeRow[] = [],
): ScopeRow[] {
  const given = rows
    .map(({number, scope, module, changes, impact, notes = ''}) => ({
      number,
      scope: scope.trim(),
      module: module.trim(),
      changes: changes.trim(),
      impact,
      notes: notes.trim(),
    }))
    .filter(row => row.scope + row.module + row.changes + row.notes !== '')
    .toSorted((a, b) => IMPACTS.indexOf(a.impact) - IMPACTS.indexOf(b.impact));
  if (given.some(r => r.scope === '' || r.module === '' || r.changes === '')) {
    throw new IncompleteScopeRowError();
  }
  const left = new Set(before);
  /** Takes the row it was before, so that no other is taken for it. */
  const take = (is: (row: ScopeRow) => boolean) => {
    const was = [...left].find(is);
    if (was) left.delete(was);
    return was?.number;
  };
  // All those given by number first: one without can't take theirs.
  const byNumber = given.map(row => take(was => was.number === row.number));
  const kept = given.map(
    (row, at) =>
      byNumber[at] ??
      take(was => was.scope === row.scope && was.module === row.module),
  );
  let last = Math.max(0, ...before.map(row => row.number));
  return given.map((row, at) => ({...row, number: kept[at] ?? ++last}));
}

/** One of them on one line: `S1: api, auth/: Adds Google sign-in. Impact: Low.` */
export function scopeText(row: ScopeRow): string {
  const impact = `${row.impact.charAt(0).toUpperCase()}${row.impact.slice(1)}`;
  const changes = row.changes.replace(/\.$/, '');
  return `S${row.number}: ${row.scope}, ${row.module}: ${changes}. Impact: ${impact}.${row.notes === '' ? '' : ` ${row.notes}`}`;
}

/** What a tool takes to say what a task is for and what it changes. */
export const planShape = {
  overview: z
    .string()
    .optional()
    .describe(
      "What the task is for and why, and the main idea of how it is done, in two or three sentences. Not questions, progress, tests or what a command gave. Name another task by its key after a #, like #TUK-9: it is then linked. So in the scope's notes.",
    ),
  scope: z
    .array(
      z.object({
        number: z
          .number()
          .int()
          .optional()
          .describe(
            'Its number, like 2 for S2, if the task has this row already: it keeps it. Leave it out for a new row, which gets the next.',
          ),
        scope: z
          .string()
          .describe(
            "The app, package or repo the place is in, by the name the project uses. With only one, the project's name. `root` for files outside all of them.",
          ),
        module: z
          .string()
          .describe(
            'The folder or file in it, like `auth/` or `users/user.entity.ts`. A folder only if several files in it change.',
          ),
        changes: z
          .string()
          .describe('What will be different there, in a few words.'),
        impact: z
          .enum(IMPACTS)
          .describe(
            'low if only what is new is affected, medium if something that works now could break, high if many parts depend on it or it is hard to undo.',
          ),
        notes: z
          .string()
          .optional()
          .describe(
            'For medium and high, what could break. Otherwise only if there is something to know.',
          ),
      }),
    )
    .optional()
    .describe(
      'Every place the task changes, one row each. It replaces all the rows there are, so give the ones that stay too.',
    ),
  left_out: z
    .string()
    .optional()
    .describe(
      "What the task doesn't do, though it could be expected to, in a few words.",
    ),
};

/** What a tool takes to say which tasks come first. */
export const needsShape = {
  needs: z
    .array(z.string())
    .optional()
    .describe(
      "The keys of the tasks that must be done before this one, like TUK-9: only those it can't be built or tested without. It replaces the ones there are.",
    ),
};
