/** Shortened words, whose full stop ends no sentence. */
const SHORT =
  /(?:^|[\s(])(?:e\.g|i\.e|etc|vs|cf|approx|fig|mr|mrs|ms|dr|st)\.$/i;

/**
 * The first sentence of a message, for a line that opens to all of it. A
 * full stop inside a word, like in `service.ts` or `e.g.`, ends none.
 * Without one, it is the first line.
 */
export function firstSentence(text: string): string {
  const line = text.trim().split('\n')[0]!.trim();
  // A sentence ends where space or nothing follows, past a closing quote.
  for (const end of line.matchAll(/[.!?]+["'”’)\]*_`]*(?=\s|$)/g)) {
    const sentence = line.slice(0, end.index + end[0].length);
    if (!SHORT.test(sentence)) return sentence;
  }
  return line;
}
