// A task's questions as its page shows them: in what order, what each answer
// says in short, and who asked.
import type {Chat, Question} from '@/lib/api';

/** By number: one answered stays where it is. */
export function inOrder(questions: readonly Question[]): Question[] {
  return [...questions].sort((a, b) => a.number - b.number);
}

/** What the Questions head says, like `1 open · 2 answered`. Nothing when there are none. */
export function questionsMeta(questions: readonly Question[]): string {
  const open = questions.filter(q => q.answeredAt === null).length;
  const answered = questions.length - open;
  return [
    ...(open > 0 ? [`${open} open`] : []),
    ...(answered > 0 ? [`${answered} answered`] : []),
  ].join(' · ');
}

/** The number the next question, goal, milestone or work item gets. */
export function nextNumber(numbered: ReadonlyArray<{number: number}>): number {
  return Math.max(0, ...numbered.map(n => n.number)) + 1;
}

/**
 * An answered question's answer in short: the options picked, or the
 * person's own words when none were; and their words, under it, when there
 * were options too.
 */
export function answerOf(question: Question): {answer: string; words?: string} {
  const labels = question.chosenOptions.flatMap(
    at => question.options[at]?.label ?? [],
  );
  if (labels.length === 0) return {answer: question.customAnswer ?? ''};
  return {
    answer: labels.join(', '),
    ...(question.customAnswer !== null && {words: question.customAnswer}),
  };
}

/** Who asked a question: one of the task's agents, a chat, or the person. */
export type Asker<Session> =
  /** Its session, unless the workflow ended it since. */
  | {kind: 'agent'; session: Session | undefined}
  | {kind: 'chat'; session: Session}
  | {kind: 'person'};

/** Who asked, among the task's sessions and the project's chats. */
export function askerOf<Session extends Pick<Chat, 'id' | 'agentId'>>(
  question: Question,
  sessions: readonly Session[],
): Asker<Session> {
  if (question.sessionId === null) return {kind: 'person'};
  const session = sessions.find(s => s.id === question.sessionId);
  // A named agent's session is the task's, not a chat.
  return session && session.agentId === null
    ? {kind: 'chat', session}
    : {kind: 'agent', session};
}

/** The open questions the task's agents asked that wait in its Activity, by number: not one skipped. */
export function waitingFrom(
  questions: readonly Question[],
  sessions: ReadonlyArray<Pick<Chat, 'id' | 'agentId'>>,
): Question[] {
  return inOrder(questions).filter(
    q =>
      q.answeredAt === null &&
      q.skippedAt === null &&
      askerOf(q, sessions).kind === 'agent',
  );
}

/**
 * Those of the waiting questions still up over the thread: once the person
 * writes something in place of an answer, one asked before that waits in the
 * thread, where it was asked.
 */
export function stillUp(
  waiting: readonly Question[],
  /** When the person last wrote, if they did. */
  wrote: Date | null,
): Question[] {
  return waiting.filter(q => wrote === null || q.createdAt >= wrote);
}

/** Which waiting question is up in the Activity, and whether to go to it. */
export interface QuestionUp {
  id: string;
  /** It is brought into view, ready to answer. */
  goTo: boolean;
}

/** The question that shows over the thread: the one picked, else the first. */
export const upOf = (
  waiting: readonly Question[],
  up: QuestionUp | null,
): Question | undefined => waiting.find(q => q.id === up?.id) ?? waiting[0];

/** The id a search knows a question that waits over the thread by. */
export const waitingPart = (question: Pick<Question, 'id'>): string =>
  `waits-${question.id}`;

/** The answer a line of the thread says: the options picked and the person's words, together. */
export function saidOf(question: Question): string {
  const {answer, words} = answerOf(question);
  return words === undefined ? answer : `${answer}, ${words}`;
}
