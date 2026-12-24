/** When something was said, in short: `10:41` today, `Mon` this week, `3 Oct` before. */
export function whenOf(at: Date, now: Date): string {
  const day = (date: Date) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const days = Math.round((day(now) - day(at)) / 86_400_000);
  if (days === 0) {
    return at.toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'});
  }
  if (days < 7) return at.toLocaleDateString('en-GB', {weekday: 'short'});
  return at.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    ...(at.getFullYear() !== now.getFullYear() && {year: 'numeric'}),
  });
}
