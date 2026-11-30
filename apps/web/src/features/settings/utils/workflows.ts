/**
 * What the saved workflows are for, by their names in the order saved: new
 * tasks copy their board from the first.
 */
export function workflowsHint(names: readonly string[]): string {
  const [first, ...others] = names;
  if (first === undefined) return 'None is saved, so new tasks get no board.';
  if (others.length === 0) {
    return `New tasks copy their board from the only one saved, ${first}.`;
  }
  const rest =
    others.length === 1
      ? `${others[0]} is the other.`
      : `${others.slice(0, -1).join(', ')} and ${others.at(-1)} are the others.`;
  return `New tasks copy their board from the first saved one, ${first}. ${rest}`;
}
