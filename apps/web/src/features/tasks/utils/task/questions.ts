// A task's questions as its page shows them: open ones first, what each
// answer says in short, and who asked and hears it.
import type {Chat, Question, WorkItem} from '@/lib/api';

/** The agents tukod runs, by their profile's id, as people know them. */
const AGENTS: Record<string, string> = {'claude-code': 'Claude Code'};

/** An agent's name, like `Claude Code` for `claude-code`. */
export function agentName(agent: string | undefined): string {
  if (agent === undefined) return 'Claude Code';
  return AGENTS[agent] ?? agent;
}

/** The open questions, then the answered ones, each by number. */
export function inOrder(questions: readonly Question[]): Question[] {
  const byNumber = [...questions].sort((a, b) => a.number - b.number);
  return [
    ...byNumber.filter(q => q.answeredAt === null),
    ...byNumber.filter(q => q.answeredAt !== null),
  ];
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

/** Who asked a question, and who hears its answer. */
export interface Asker {
  /** Like `Claude Code on W3`, `chat` or `You`. */
  askedBy: string;
  /** Like `Claude Code on W3`, as in “The answer goes to …”. */
  answersTo: string;
}

/**
 * Who asked: one of the task's agents, about a work item or not, the
 * chat's, or the person. An agent hears the answer to its own; one the
 * person asked is for whoever works the task.
 */
export function askerOf(
  question: Question,
  items: ReadonlyArray<Pick<WorkItem, 'id' | 'number'>>,
  sessions: ReadonlyArray<Pick<Chat, 'id' | 'agent' | 'agentId'>>,
): Asker {
  const item = items.find(i => i.id === question.workItemId);
  if (item) {
    const session = sessions.find(s => s.id === question.sessionId);
    const who = `${agentName(session?.agent)} on W${item.number}`;
    return {askedBy: who, answersTo: who};
  }
  if (question.sessionId !== null) {
    const session = sessions.find(s => s.id === question.sessionId);
    // A named agent's session is the task's, not a chat.
    if (session && session.agentId === null) {
      return {
        askedBy: 'chat',
        answersTo: `${agentName(session.agent)} in the chat`,
      };
    }
    const agent = agentName(session?.agent);
    return {askedBy: agent, answersTo: agent};
  }
  return {askedBy: 'You', answersTo: 'whoever works this task'};
}
