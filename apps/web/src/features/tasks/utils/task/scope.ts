// A task's places have no ids: each is known by where it is in the scope,
// which the backend keeps with those that could break the most first.
import type {Impact, ScopePlace} from '@tukod/ui';

/** From the one that could break the most. */
const IMPACTS: readonly Impact[] = ['high', 'medium', 'low'];

/** The places as the backend keeps them, and the number of one of them, from 1. */
function placed(
  places: readonly ScopePlace[],
  place: ScopePlace,
): {scope: ScopePlace[]; number: number} {
  const scope = places.toSorted(
    (a, b) => IMPACTS.indexOf(a.impact) - IMPACTS.indexOf(b.impact),
  );
  return {scope, number: scope.indexOf(place) + 1};
}

/** With one more place, and the number it gets. */
export function withPlace(places: readonly ScopePlace[], place: ScopePlace) {
  return placed([...places, place], place);
}

/** With the place of that number changed, and the number it has then. */
export function changedPlace(
  places: readonly ScopePlace[],
  number: number,
  change: Partial<ScopePlace>,
) {
  const changed = {...places[number - 1]!, ...change};
  return placed(places.with(number - 1, changed), changed);
}

/** Without the place of that number. */
export function withoutPlace(
  places: readonly ScopePlace[],
  number: number,
): ScopePlace[] {
  return places.filter((_, at) => at !== number - 1);
}

const isAt = (a: ScopePlace, b: ScopePlace) =>
  a.scope === b.scope && a.module === b.module;

/**
 * The number the place its page showed last has now: another impact, or its
 * agent, may have moved it. Where it isn't there any more, the number stays.
 */
export function numberNow(
  places: readonly ScopePlace[],
  number: number,
  last: ScopePlace | undefined,
): number {
  const here = places[number - 1];
  if (last === undefined || (here && isAt(here, last))) return number;
  const at = places.findIndex(place => isAt(place, last));
  return at === -1 ? number : at + 1;
}
