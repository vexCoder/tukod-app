// Code comments for tests.
import type {CodeComment} from '@/lib/api';

/** One line of the diff, with its sign, for a comment to be about. */
export function aboutLine(
  side: 'old' | 'new',
  line: number,
  signed: string,
): CodeComment['place'] {
  const at = {side, line};
  return {from: at, to: at, numbers: {from: line, to: line}, lines: [signed]};
}

/** C`number` on a line of `path`, open, on no work item's line, or as `more` says. */
export const commentOn = (
  number: number,
  path: string,
  line: number,
  more: Partial<CodeComment> = {},
): CodeComment => ({
  id: `comment-${number}`,
  taskId: 'task-1',
  number,
  item: null,
  path,
  place: aboutLine('new', line, `+line ${line}`),
  text: `Comment ${number}.`,
  askedAt: null,
  doneAt: null,
  outcome: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  ...more,
});
