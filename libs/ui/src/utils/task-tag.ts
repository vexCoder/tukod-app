// A task tagged in a text, by its key after a `#`, like #TUK-9.

/** The same as the backend reads them. */
const TAG =
  /(?<![\p{L}\p{N}#/])#([a-z][a-z0-9]*-[1-9][0-9]*)(?![\p{L}\p{N}])/giu;

/** A part of a text: plain words, or the key of a task tagged there. */
export type TextPart = {text: string} | {tag: string; text: string};

/** The text cut at each tag in it, in order. */
export function splitTags(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let from = 0;
  for (const match of text.matchAll(TAG)) {
    if (match.index > from) parts.push({text: text.slice(from, match.index)});
    parts.push({tag: match[1]!.toUpperCase(), text: match[0]});
    from = match.index + match[0].length;
  }
  if (from < text.length) parts.push({text: text.slice(from)});
  return parts;
}
