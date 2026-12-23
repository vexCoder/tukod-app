import {z} from 'zod';
import {UnknownOptionError} from './question.errors';
import type {Answer, QuestionService} from './question.service';

// What the tools about questions take, the same in a chat as for a task's
// agent, and how an answer in words becomes one the service takes.

/** The question's number, like 2 for Q2. */
export const questionNumber = z
  .number()
  .int()
  .min(1)
  .describe('The number of the question, like 2 for Q2.');

const options = z.array(
  z.object({
    label: z.string(),
    description: z.string().optional().describe('What picking it means.'),
  }),
);

/** What asking takes. */
export const askShape = {
  text: z.string(),
  options: options.optional(),
  multiple: z
    .boolean()
    .optional()
    .describe('Whether several options can be picked. Defaults to one.'),
};

/** What changing one takes: what isn't given stays. */
export const changeShape = {
  text: z.string().optional(),
  options: options
    .optional()
    .describe('All of its options, in place of those it has.'),
  multiple: z.boolean().optional(),
};

/** What recording an answer takes. */
export const answerShape = {
  options: z
    .array(z.string())
    .optional()
    .describe(
      'The labels of the options they chose, as the question has them.',
    ),
  text: z.string().optional().describe('Their answer in their own words.'),
};

/** What recording an answer is for, in every tool that does it. */
export const ANSWER_FOR =
  'Records what the person decided about a question when they told you in a message or a comment, instead of picking it themself. Only what they said: never answer for them.';

/** Records the answer the person gave in words, as the session's agent heard it. */
export async function recordAnswer(
  questionService: QuestionService,
  taskId: string,
  number: number,
  {options: labels, text}: {options?: string[]; text?: string},
  sessionId: string | null,
): Promise<void> {
  const answer: Answer = {...(text !== undefined && {text})};
  if (labels !== undefined && labels.length > 0) {
    const question = (await questionService.listQuestions(taskId)).find(
      q => q.number === number,
    );
    answer.options = labels.map(label => {
      const at = question?.options.findIndex(
        option => option.label.toLowerCase() === label.trim().toLowerCase(),
      );
      // One that isn't there is refused by the service.
      if (question && at === -1) throw new UnknownOptionError(number, label);
      return at ?? 0;
    });
  }
  await questionService.answerQuestion(
    taskId,
    number,
    answer,
    sessionId === null ? {} : {bySessionId: sessionId},
  );
}
