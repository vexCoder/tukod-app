/**
 * How long ago, as a list's meta says it: `now`, `12m`, `4h`, `2d`, `1w`,
 * `3mo`, `1y`. Each counts whole units, rounding down.
 */
export function ageOf(at: Date, now: Date): string {
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60_000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  if (days < 30) return `${Math.floor(days / 7)}w`;
  if (days < 365) return `${Math.floor(days / 30)}mo`;
  return `${Math.floor(days / 365)}y`;
}

/**
 * How long ago, spelled out as a sentence says it: `a moment`, `1 minute`,
 * `4 hours`, `3 days`, `2 weeks`, `3 months`, `1 year`. Each counts whole
 * units, rounding down, as `ageOf` does.
 */
export function spanOf(at: Date, now: Date): string {
  const age = ageOf(at, now);
  if (age === 'now') return 'a moment';
  const count = Number.parseInt(age, 10);
  const unit = UNITS[age.slice(String(count).length)]!;
  return `${count} ${unit}${count === 1 ? '' : 's'}`;
}

const UNITS: Record<string, string> = {
  m: 'minute',
  h: 'hour',
  d: 'day',
  w: 'week',
  mo: 'month',
  y: 'year',
};
