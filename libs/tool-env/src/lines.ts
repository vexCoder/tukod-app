// A .env file's lines, read and changed one at a time. Everything else in the
// file stays as it was typed: comments, blank lines and how values are quoted.

/** A name and its value, as a .env file gives them. */
export interface EnvLine {
  name: string;
  /** Without its quotes. It can take several lines. */
  value: string;
}

/** A piece of the file: a line with a name and value, or anything else. */
interface Piece {
  /** The piece as typed, without the line break that ends it. */
  raw: string;
  line?: EnvLine & {
    /** Up to the value, like `export DB_HOST = `. */
    before: string;
    /** What the value is in, like `"`; nothing if in none. */
    quote: string;
    /** After the value, like a comment. */
    after: string;
  };
}

const START = /^(\s*(?:export\s+)?([A-Za-z_][\w.-]*)\s*=[^\S\n]*)(.*)$/;
const QUOTES = ['"', "'", '`'];
/** What a name can be, as what reads .env files takes it. */
const NAME = /^[A-Za-z_][\w.-]*$/;

export function isLineName(name: string): boolean {
  return NAME.test(name);
}

/** The file's names and values, in order. */
export function envLines(text: string): EnvLine[] {
  return piecesOf(text).flatMap(({line}) =>
    line ? [{name: line.name, value: line.value}] : [],
  );
}

/** The file with its line at `at` saying this instead. */
export function withLine(text: string, at: number, line: EnvLine): string {
  let seen = -1;
  return joined(
    text,
    piecesOf(text).map(piece => {
      if (!piece.line || (seen += 1) !== at) return piece;
      const {before, quote, after, name, value} = piece.line;
      const start = before.replace(name, () => line.name);
      const written =
        line.value === value
          ? quote + value + quote
          : quoted(line.value, quote);
      return {raw: start + written + after};
    }),
  );
}

/** The file with the line at its end. */
export function withNewLine(text: string, line: EnvLine): string {
  const start =
    text === '' || text.endsWith('\n') ? text : text + breakOf(text);
  return `${start}${line.name}=${quoted(line.value)}${breakOf(text)}`;
}

/** The file without its line at `at`. */
export function withoutLine(text: string, at: number): string {
  let seen = -1;
  return joined(
    text,
    piecesOf(text).filter(({line}) => !line || (seen += 1) !== at),
  );
}

function piecesOf(text: string): Piece[] {
  const rows = text.split(/\r?\n/);
  const pieces: Piece[] = [];
  for (let at = 0; at < rows.length; at += 1) {
    const row = rows[at]!;
    const [, before, name, rest] = START.exec(row) ?? [];
    if (before === undefined || name === undefined || rest === undefined) {
      pieces.push({raw: row});
      continue;
    }
    const quote = QUOTES.find(q => rest.startsWith(q)) ?? '';
    if (quote !== '') {
      // A quoted value goes on until its quote, over several lines if it has to.
      const from = [rest.slice(1), ...rows.slice(at + 1)].join('\n');
      const end = endOf(from, quote);
      if (end >= 0) {
        const value = from.slice(0, end);
        const rowEnd = from.indexOf('\n', end);
        const after = from.slice(end + 1, rowEnd < 0 ? undefined : rowEnd);
        pieces.push({
          raw: before + quote + value + quote + after,
          line: {name, value, before, quote, after},
        });
        at += value.split('\n').length - 1;
        continue;
      }
    }
    // Otherwise it ends at a comment, or with the line.
    const comment = rest.search(/\s+#|^#/);
    const kept = comment < 0 ? rest : rest.slice(0, comment);
    const value = kept.trimEnd();
    pieces.push({
      raw: row,
      line: {name, value, before, quote: '', after: rest.slice(value.length)},
    });
  }
  return pieces;
}

/** Where the quote closes, past ones after a backslash. */
function endOf(text: string, quote: string): number {
  for (let at = 0; at < text.length; at += 1) {
    if (text[at] === '\\') at += 1;
    else if (text[at] === quote) return at;
  }
  return -1;
}

/** The value as it is written: in the quotes it had if it can be, and in others only if it has to be. */
function quoted(value: string, had = ''): string {
  if (had !== '' && fits(value, had)) return had + value + had;
  const plain =
    !/[\n#]/.test(value) &&
    value === value.trim() &&
    !QUOTES.some(q => value.startsWith(q));
  if (plain) return value;
  // In double quotes, what reads the file can take \ and $ for more than they are.
  const order = /[\\$]/.test(value) ? ["'", '`', '"'] : QUOTES;
  const quote = order.find(q => fits(value, q));
  return quote === undefined ? value : quote + value + quote;
}

/** Whether the value ends where its quotes do. */
const fits = (value: string, quote: string) =>
  endOf(value + quote, quote) === value.length;

const breakOf = (text: string) => (text.includes('\r\n') ? '\r\n' : '\n');

const joined = (text: string, pieces: Piece[]) =>
  pieces
    .map(({raw}) => raw)
    .join('\n')
    .replaceAll('\n', breakOf(text));
