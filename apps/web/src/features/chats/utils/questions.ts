// The questions a chat asked, as the card over its message box shows them:
// one at a time, with a way back to those answered.
import type {ChatQuestion} from '@/lib/api';

/** Names a question: its task, and its number there. */
export type QuestionRef = Pick<ChatQuestion, 'taskId' | 'number'>;

/** The question that is up, and its place among those it was asked with. */
export interface QuestionCard {
  shown: ChatQuestion;
  /** Like `For TUK-12 · 1 answered`. */
  about: string;
  /** Its place, from 1. */
  at: number;
  of: number;
  before: ChatQuestion | undefined;
  after: ChatQuestion | undefined;
}

const is = (ref: QuestionRef | undefined) => (question: ChatQuestion) =>
  question.taskId === ref?.taskId && question.number === ref.number;

/** It is still to be answered or skipped. */
const waits = ({answeredAt, skippedAt}: ChatQuestion) =>
  answeredAt === null && skippedAt === null;

/** It was skipped, and the chat has heard so: it is no longer asked. */
const leftFor = ({answeredAt, toldAnswer}: ChatQuestion) =>
  answeredAt === null && toldAnswer === '';

/**
 * What is up: the question picked, or else the first that waits. `null` once
 * none does, unless one is picked to talk about.
 */
export function cardOf(
  questions: readonly ChatQuestion[],
  picked: QuestionRef | undefined,
): QuestionCard | null {
  const asked = questions.filter(q => !leftFor(q) || is(picked)(q));
  const shown = asked.find(is(picked)) ?? asked.find(waits);
  if (!shown) return null;
  const at = asked.indexOf(shown);
  const answered = asked.filter(q => q.answeredAt !== null).length;
  const keys = [...new Set(asked.map(q => q.taskKey))].join(', ');
  return {
    shown,
    about:
      answered === 0 ? `For ${keys}` : `For ${keys} · ${answered} answered`,
    at: at + 1,
    of: asked.length,
    before: asked[at - 1],
    after: asked[at + 1],
  };
}

/** Which is up after `done` is: the next that waits, or one before it. */
export function nextAfter(
  questions: readonly ChatQuestion[],
  done: QuestionRef,
): QuestionRef | undefined {
  const at = questions.findIndex(is(done));
  const waiting = (q: ChatQuestion) => waits(q) && !is(done)(q);
  return questions.slice(at + 1).find(waiting) ?? questions.find(waiting);
}
