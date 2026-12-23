import {cn} from '../../utils/cn';
import type {CodeLine, CodeRole, CodeToken} from '../../utils/highlight';

const COLOR: Record<CodeRole, string> = {
  key: 'text-syn-key',
  string: 'text-syn-string',
  fn: 'text-syn-fn',
  type: 'text-syn-type',
  comment: 'text-syn-comment',
  added: 'text-done',
  removed: 'text-failed',
};

/** Part of a line, from its first character up to, not with, its last. */
export interface CodeSpan {
  from: number;
  to: number;
}

export interface CodeTextProps {
  /** The line as it is. */
  text: string;
  /** Its coloured parts; plain without, or when they are of another text. */
  parts?: CodeLine | null;
  /** The part of it that stands out, and in what colour, as CSS gives it. */
  mark?: (CodeSpan & {color: string}) | null;
  /** Quieter, as a line that didn't change is. Its comments are quiet already. */
  dim?: boolean;
}

/** The parts between two characters of the line. */
function cut(parts: CodeLine, from: number, to: number): CodeToken[] {
  let at = 0;
  return parts.flatMap(({text, role}) => {
    const piece = text.slice(Math.max(0, from - at), Math.max(0, to - at));
    at += text.length;
    return piece === '' ? [] : [{text: piece, role}];
  });
}

/** One line of code, in its colours. */
export function CodeText({text, parts, mark, dim = false}: CodeTextProps) {
  const known = parts && parts.map(p => p.text).join('') === text;
  const line: CodeLine = known ? parts : [{text, role: null}];
  const draw = (tokens: CodeLine) =>
    tokens.map(({text: piece, role}, at) => (
      <span
        key={at}
        data-role={role ?? undefined}
        className={cn(
          role && COLOR[role],
          dim && role !== 'comment' && 'opacity-(--code-dim)',
        )}
      >
        {piece}
      </span>
    ));
  if (!mark) return draw(line);
  return (
    <>
      {draw(cut(line, 0, mark.from))}
      <span
        data-changed
        style={{
          backgroundColor: `color-mix(in srgb, ${mark.color} 38%, transparent)`,
        }}
        className="text-fg"
      >
        {text.slice(mark.from, mark.to)}
      </span>
      {draw(cut(line, mark.to, text.length))}
    </>
  );
}
