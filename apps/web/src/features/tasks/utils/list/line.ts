// A task in one line, as its row in the Tasks list shows it: what failed,
// then what needs you, then what its agents are doing.
import type {EventTone} from '@tukod/ui';
import type {Question} from '@/lib/api';
import type {LineMark, SessionLine} from '@/utils/session-feed/line';
import type {ItemFailure, WatchedSession} from './progress';

/** What the line is about, which its icon shows. */
export type TaskLineMark = LineMark | 'question' | 'approve' | 'waiting';

export interface TaskLine {
  tone: EventTone;
  mark: TaskLineMark;
  /** Whose it is, like W1 or Q2. */
  of?: string;
  text: string;
  code?: string;
  /** Which line it is: a new one rolls in over the old. */
  id: string;
}

export interface TaskLineInput {
  /** The session that says most about the task, if one is busy. */
  watched: WatchedSession | null;
  /** That session's own line, once its log is in. */
  sessionLine: SessionLine | null;
  /** What went wrong with a work item's last move, if one's did. */
  failure: ItemFailure | null;
  questions: ReadonlyArray<
    Pick<Question, 'id' | 'number' | 'text' | 'answeredAt'>
  >;
  /** How many work items are done and wait to be approved. */
  awaitingOk: number;
}

/**
 * The task's line: a failure its busy agent hit, or else what went wrong
 * with a work item's last move; then an agent waiting on you, the first
 * question not yet answered, or work items waiting for your OK; then what a
 * working agent is doing. `null` when nothing is going on.
 */
export function taskLine({
  watched,
  sessionLine,
  failure,
  questions,
  awaitingOk,
}: TaskLineInput): TaskLine | null {
  const of = watched ? `W${watched.number}` : undefined;
  if (watched && sessionLine?.tone === 'failed') return {...sessionLine, of};
  if (failure) {
    return {
      tone: 'failed',
      mark: 'failed',
      of: `W${failure.number}`,
      text: failure.message,
      id: `failure-${failure.number}-${failure.at.getTime()}`,
    };
  }
  if (watched?.status === 'waiting') {
    return sessionLine?.tone === 'needs-you'
      ? {...sessionLine, of}
      : {
          tone: 'needs-you',
          mark: 'waiting',
          of,
          text: 'Waits for you',
          id: `waits-${watched.sessionId}`,
        };
  }
  const open = questions
    .filter(q => q.answeredAt === null)
    .sort((a, b) => a.number - b.number)[0];
  if (open) {
    return {
      tone: 'needs-you',
      mark: 'question',
      of: `Q${open.number}`,
      text: open.text,
      id: open.id,
    };
  }
  if (awaitingOk > 0) {
    return {
      tone: 'needs-you',
      mark: 'approve',
      text:
        awaitingOk === 1
          ? '1 work item waits for your OK'
          : `${awaitingOk} work items wait for your OK`,
      id: `approve-${awaitingOk}`,
    };
  }
  if (watched?.status === 'working') {
    return sessionLine && sessionLine.tone !== 'quiet'
      ? {...sessionLine, of}
      : {
          tone: 'working',
          mark: null,
          of,
          text: 'Working',
          id: `works-${watched.sessionId}`,
        };
  }
  return null;
}
