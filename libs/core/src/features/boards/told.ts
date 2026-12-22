/**
 * What an agent was told of its project's rules and its task, line by line:
 * each line under a key that stays the same when what it says changes.
 */
export type Told = Record<string, string>;

/** Lines that go once they are seen to: nothing to say about it. */
const SEEN_TO = /\.request$/;

/**
 * What changed from what an agent was told to what is so now, as a note for
 * it. `null` when nothing did.
 */
export function changedSince(before: Told, now: Told): string | null {
  const lines = [
    ...Object.entries(now)
      .filter(([key, line]) => before[key] !== line)
      .map(([, line]) => `- ${line}`),
    ...Object.entries(before)
      .filter(([key]) => !Object.hasOwn(now, key) && !SEEN_TO.test(key))
      .map(([, line]) => `- No longer so: ${line}`),
  ];
  return lines.length > 0
    ? ['Changed since last time:', ...lines].join('\n')
    : null;
}
