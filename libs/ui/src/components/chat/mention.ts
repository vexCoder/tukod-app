// The name being typed after an `@` in a message, and what takes its place.

/** A name begun with an `@`: where the `@` is, and what is typed after it. */
export interface MentionBegun {
  from: number;
  term: string;
}

/**
 * The name being typed where the caret is, if one is: from the last `@` on
 * its line, unless a letter or number is right before it, as in an email.
 */
export function mentionAt(text: string, caret: number): MentionBegun | null {
  const before = text.slice(0, caret);
  const from = before.lastIndexOf('@');
  if (from === -1 || /[\p{L}\p{N}]$/u.test(before.slice(0, from))) return null;
  const term = before.slice(from + 1);
  return /^\s|\n/.test(term) ? null : {from, term};
}

/**
 * The ones whose name goes with what is typed: any of its words starts so,
 * those whose first does first. None once the only one left is typed whole.
 */
export function matching<M extends {name: string}>(
  mentions: readonly M[],
  term: string,
): M[] {
  const typed = term.toLowerCase();
  const first = mentions.filter(m => m.name.toLowerCase().startsWith(typed));
  const later = mentions.filter(
    m => !first.includes(m) && m.name.toLowerCase().includes(` ${typed}`),
  );
  const found = [...first, ...later];
  return found.length === 1 && found[0]!.name.toLowerCase() === typed
    ? []
    : found;
}

/** The text with the name in place of what was typed, and where the caret goes: past a space after it. */
export function withMention(
  text: string,
  {from, term}: MentionBegun,
  name: string,
): {text: string; caret: number} {
  const rest = text.slice(from + 1 + term.length);
  const said = `@${name} `;
  return {
    text: text.slice(0, from) + said + rest.replace(/^ /, ''),
    caret: from + said.length,
  };
}
