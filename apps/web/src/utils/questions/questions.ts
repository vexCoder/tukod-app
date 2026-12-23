// A question and its answer between the API and the form that shows it, in
// the chat and on a task's page alike.
import type {OpenQuestionProps, QuestionAnswer} from '@tukod/ui';
import type {Question} from '@/lib/api';

/** What the form shows of a question: its words, its options, and its answer if it has one. */
export function formOf(
  question: Question,
): Pick<
  OpenQuestionProps,
  'number' | 'text' | 'multiple' | 'options' | 'answer'
> {
  return {
    number: question.number,
    text: question.text,
    multiple: question.multiple,
    options: question.options.map(({label, description}) => ({
      label,
      ...(description !== null && {description}),
    })),
    ...(question.answeredAt !== null && {
      answer: {
        chosen: question.chosenOptions,
        words: question.customAnswer ?? '',
      },
    }),
  };
}

/** An answer as the API takes it: the options picked, the words, or both. */
export function givenOf({chosen, words}: QuestionAnswer): {
  options?: number[];
  text?: string;
} {
  return {
    ...(chosen.length > 0 && {options: chosen}),
    ...(words !== '' && {text: words}),
  };
}
