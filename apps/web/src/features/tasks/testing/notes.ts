// Lines for review notes in tests.
import type {NotedLines} from '@tukod/ui';

/** One line of the diff, with its sign, for a note to be about. */
export function aboutLine(
  side: 'old' | 'new',
  line: number,
  signed: string,
): NotedLines {
  const at = {side, line};
  return {from: at, to: at, numbers: {from: line, to: line}, lines: [signed]};
}
