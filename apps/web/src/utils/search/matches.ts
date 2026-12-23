// A search in what was said and done, by its data: what isn't drawn, like
// what a fold holds, is found too.

/** One text to look in, drawn as the `Part` of that id. */
export interface SearchPart {
  id: string;
  /** Its words as they are drawn, each piece of it on a line of its own. */
  text: string;
  /** The parts that must be open to see it. */
  inside: readonly string[];
}

/** Where the words were found: the part, and which of those in it, from 0. */
export interface Match {
  part: string;
  nth: number;
  inside: readonly string[];
}

/** Where the words start in the text, whatever their case, none over another. */
export function placesOf(text: string, words: string): number[] {
  const wanted = words.trim().toLowerCase();
  if (wanted === '') return [];
  const within = text.toLowerCase();
  const places: number[] = [];
  for (
    let at = within.indexOf(wanted);
    at >= 0;
    at = within.indexOf(wanted, at + wanted.length)
  ) {
    places.push(at);
  }
  return places;
}

/** Every place the words are, in the parts' order. */
export function matchesOf(
  parts: readonly SearchPart[],
  words: string,
): Match[] {
  return parts.flatMap(({id, text, inside}) =>
    placesOf(text, words).map((_, nth) => ({part: id, nth, inside})),
  );
}
