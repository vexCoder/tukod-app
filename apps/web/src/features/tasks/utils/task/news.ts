// What came on top of a task's activity while its reader is further down.
import type {Row} from './rows';

/** The ids of what is worth going up for in the rows, to know later what is new. */
export const newsIn = (rows: readonly Row[]): string[] =>
  rows.filter(row => row.news).map(row => row.id);

/**
 * The rows above the one being read, newest first; none at the top, or when
 * that row isn't there any more.
 */
export function above(rows: readonly Row[], reading: string | null): Row[] {
  const at = rows.findIndex(row => row.id === reading);
  return rows.slice(0, Math.max(at, 0));
}
