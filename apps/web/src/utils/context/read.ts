/**
 * When a report was read, as the context panel says it: `just now`,
 * `3 min ago`, `2 h ago`, `4 d ago`. Each counts whole units, rounding down.
 */
export function readAgo(at: Date, now: Date): string {
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.floor(hours / 24)} d ago`;
}

/** From this long ago, a read report is old enough to show the live total beside it. */
export const STALE_AFTER = 30 * 60_000;

/** Whether a report read at `at` is old by `now`. */
export function isStale(at: Date, now: Date): boolean {
  return now.getTime() - at.getTime() >= STALE_AFTER;
}
