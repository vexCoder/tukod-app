// The name being typed after an `@` in a message, or the task after a `#`, and
// what takes its place.

/** What a name begins with: an agent's an `@`, a task's a `#`. */
export type Sign = '@' | '#';

/** A name begun with its sign: where the sign is, and what is typed after it. */
export interface MentionBegun {
  from: number;
  term: string;
}

/**
 * The name being typed where the caret is, if one is: from the last sign on
 * its line, unless a letter or number is right before it, as in an email, or
 * another sign, as in a heading.
 */
export function mentionAt(
  text: string,
  caret: number,
  sign: Sign = '@',
): MentionBegun | null {
  const before = text.slice(0, caret);
  const from = before.lastIndexOf(sign);
  if (from === -1 || /[\p{L}\p{N}#]$/u.test(before.slice(0, from))) return null;
  const term = before.slice(from + 1);
  return /^\s|\n/.test(term) ? null : {from, term};
}

/** What can be named: an agent by its name, or a task by its key, like TUK-9. */
export interface Nameable {
  name: string;
  /** What names it in the text in place of its name, which only says what it is. */
  key?: string;
}

/** What names it in the text. */
export const saidOf = ({name, key}: Nameable) => key ?? name;

/**
 * The ones whose name goes with what is typed: any of its words starts so,
 * those whose first does first. One with a key goes with its key and its
 * number too, before any by its name. None once the only one left is typed
 * whole.
 */
export function matching<M extends Nameable>(
  mentions: readonly M[],
  term: string,
): M[] {
  const typed = term.toLowerCase();
  const byKey = ({key = ''}: M) => {
    const said = key.toLowerCase();
    return (
      said !== '' && (said.startsWith(typed) || said.endsWith(`-${typed}`))
    );
  };
  const first = mentions.filter(
    m => byKey(m) || m.name.toLowerCase().startsWith(typed),
  );
  const later = mentions.filter(
    m => !first.includes(m) && m.name.toLowerCase().includes(` ${typed}`),
  );
  const found = [
    ...first.filter(byKey),
    ...first.filter(m => !byKey(m)),
    ...later,
  ];
  return found.length === 1 && saidOf(found[0]!).toLowerCase() === typed
    ? []
    : found;
}

/** The text with the name in place of what was typed, and where the caret goes: past a space after it. */
export function withMention(
  text: string,
  {from, term}: MentionBegun,
  name: string,
  sign: Sign = '@',
): {text: string; caret: number} {
  const rest = text.slice(from + 1 + term.length);
  const said = `${sign}${name} `;
  return {
    text: text.slice(0, from) + said + rest.replace(/^ /, ''),
    caret: from + said.length,
  };
}
