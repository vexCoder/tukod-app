// What typed words find in a text: each where a word of it starts, whatever
// its case and accents.

/** A stretch of a text, and whether it is what was looked for. */
export interface FoundPiece {
  text: string;
  found: boolean;
}

/** Letters as they are looked for, each still one place. */
const plain = (text: string) =>
  Array.from(text, letter => {
    const bare = letter.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    return bare.length === letter.length ? bare : letter;
  }).join('');

/** What is typed, as the words to look for: only their letters and digits. */
const wanted = (words: string) => plain(words).match(/[\p{L}\p{N}]+/gu) ?? [];

/** Where the word starts one of the text's. */
function startsOf(text: string, word: string): number[] {
  const starts: number[] = [];
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) {
    if (at === 0 || !/[\p{L}\p{N}]/u.test(text[at - 1]!)) starts.push(at);
  }
  return starts;
}

/** Whether every one of the words starts a word of the text. Nothing typed is in any. */
export function hasWords(text: string, words: string): boolean {
  const within = plain(text);
  return wanted(words).every(word => startsOf(within, word).length > 0);
}

/**
 * The text from a word or a few before the first one found, so that shows
 * where only a line's start does. `room` is how many letters may come before it.
 */
export function nearFound(text: string, words: string, room: number): string {
  const [before, found] = piecesOf(text, words);
  if (!found || before!.found || before!.text.length <= room) return text;
  const at = before!.text.length;
  const start = text.slice(at - room - 1, at).search(/\s\S/);
  // A word longer than that is cut in it.
  return `…${text.slice(start < 0 ? at - room : at - room + start)}`;
}

/** The text in pieces, those the words find apart from the rest. */
export function piecesOf(text: string, words: string): FoundPiece[] {
  const within = plain(text);
  const found = Array.from({length: text.length}, () => false);
  for (const word of wanted(words)) {
    for (const start of startsOf(within, word)) {
      found.fill(true, start, start + word.length);
    }
  }
  const pieces: FoundPiece[] = [];
  for (const [at, is] of found.entries()) {
    const last = pieces.at(-1);
    if (last?.found === is) last.text += text[at];
    else pieces.push({text: text[at]!, found: is});
  }
  return pieces;
}
