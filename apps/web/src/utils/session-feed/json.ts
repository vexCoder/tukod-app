// JSON as it is easy to read: a line for each part, everything else in it
// exactly as it came, so no long number or escape changes.

/** Text longer than this stays as it came: laying it out would hold the page up. */
const MAX = 200_000;

const INDENT = '  ';

/** Whether the text is a JSON object or list. */
function isJson(text: string): boolean {
  if (text.length > MAX || !/^\s*[[{]/.test(text)) return false;
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/** The text laid out as JSON, or `null` when it isn't an object or a list. */
export function prettyJson(text: string): string | null {
  if (!isJson(text)) return null;
  // Its strings, its marks, and its other values, each whole.
  const parts = text.match(/"(?:[^"\\]|\\.)*"|[[\]{},:]|[^\s"[\]{},:]+/g) ?? [];
  let depth = 0;
  let out = '';
  const line = () => `\n${INDENT.repeat(depth)}`;
  for (const [at, part] of parts.entries()) {
    const before = parts[at - 1];
    if (part === '}' || part === ']') {
      depth -= 1;
      // One with nothing in it stays on its line.
      out += before === '{' || before === '[' ? part : line() + part;
    } else {
      if (before === '{' || before === '[' || before === ',') out += line();
      out += part === ':' ? ': ' : part;
      if (part === '{' || part === '[') depth += 1;
    }
  }
  return out;
}
