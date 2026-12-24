// How agents read the person's comments on lines of a task's changes.
import {z} from 'zod';
import type {CodeComment, CodeCommentService} from './code-comment.service';

export const commentsShape = {
  all: z
    .boolean()
    .optional()
    .describe('The ones that are done too. Defaults to only the open ones.'),
};

/** The task's code comments, as text for an agent: the open ones, or all. */
export async function describeComments(
  service: Pick<CodeCommentService, 'listComments'>,
  taskId: string,
  {all = false}: {all?: boolean | undefined} = {},
): Promise<string> {
  const comments = await service.listComments(taskId);
  const shown = all ? comments : comments.filter(c => c.doneAt === null);
  if (shown.length > 0) return shown.map(commentText).join('\n\n');
  return comments.length === 0
    ? 'The person has left no comments on the changes.'
    : `None are open: ${comments.map(c => `C${c.number}`).join(', ')} ${comments.length === 1 ? 'is' : 'are'} done.`;
}

/** A comment: where it is, what the person says, and its lines, as a diff. */
function commentText({
  number,
  item,
  path,
  place: {numbers, lines},
  text,
  outcome,
}: CodeComment): string {
  const where =
    numbers.from === numbers.to
      ? `line ${numbers.from}`
      : `lines ${numbers.from} to ${numbers.to}`;
  // Its numbers are then the file's before.
  const gone = lines.every(line => line.startsWith('-')) ? ' (removed)' : '';
  const of = item === null ? '' : `, changed by W${item}`;
  const code = lines.join('\n');
  const fence = fenceFor(code);
  return [
    `C${number}, on ${path}, ${where}${gone}${of}:`,
    text,
    `${fence}diff`,
    code,
    fence,
    ...(outcome === null ? [] : [`Done: ${outcome}`]),
  ].join('\n');
}

/** A fence longer than any the code has, so the code can't end it. */
function fenceFor(code: string): string {
  const longest = Math.max(
    0,
    ...(code.match(/`{3,}/g) ?? []).map(f => f.length),
  );
  return '`'.repeat(Math.max(3, longest + 1));
}
