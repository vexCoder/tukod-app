// What the cache keeps of a list when one more is added to it.

/**
 * The list with `added` at its end, unless it is there already, as when the
 * board's stream told of it before the call that added it came back. The
 * cache never holds one twice.
 */
export function withAdded<T extends {id: string}>(
  list: readonly T[] | undefined,
  added: T,
): T[] {
  if (!list) return [added];
  return list.some(x => x.id === added.id) ? [...list] : [...list, added];
}
