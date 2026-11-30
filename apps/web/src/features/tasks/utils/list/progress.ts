// How far a task's work items are, from its board, and which of its agents'
// sessions says most about it now.
import type {
  BoardWorkItem,
  Column,
  Question,
  SessionStatus,
  Task,
  WorkItem,
} from '@/lib/api';

export interface Progress {
  /** Work items in a done column, or approved. */
  done: number;
  total: number;
  /** Done, but not yet approved: they wait for the person's OK. */
  awaitingOk: number;
}

type Item = Pick<WorkItem, 'columnId' | 'approvedAt'>;

/** How many of the work items are done, and how many of those wait to be approved. */
export function progressOf(
  items: readonly Item[],
  columns: ReadonlyArray<Pick<Column, 'id' | 'category'>>,
): Progress {
  const doneColumns = new Set(
    columns.filter(c => c.category === 'done').map(c => c.id),
  );
  const inDone = (item: Item) =>
    item.columnId !== null && doneColumns.has(item.columnId);
  return {
    done: items.filter(item => item.approvedAt !== null || inDone(item)).length,
    total: items.length,
    awaitingOk: items.filter(item => item.approvedAt === null && inDone(item))
      .length,
  };
}

type Placed = Pick<WorkItem, 'id' | 'columnId' | 'approvedAt'>;

/**
 * Whether a work item came or went, moved column, or was approved or not:
 * what the task's status follows from.
 */
export function movedOn(
  before: readonly Placed[],
  after: readonly Placed[],
): boolean {
  if (before.length !== after.length) return true;
  return after.some(item => {
    const was = before.find(b => b.id === item.id);
    return (
      was === undefined ||
      was.columnId !== item.columnId ||
      was.approvedAt?.getTime() !== item.approvedAt?.getTime()
    );
  });
}

type WithSessions = Pick<BoardWorkItem, 'id'> & {
  sessions: ReadonlyArray<{id: string; status: SessionStatus}>;
};

/** Whether any of the work items' agents started, stopped or began to wait. */
export function sessionsChanged(
  before: readonly WithSessions[],
  after: readonly WithSessions[],
): boolean {
  const states = (items: readonly WithSessions[]) =>
    items
      .flatMap(item => item.sessions.map(s => `${s.id}:${s.status}`))
      .sort()
      .join(',');
  return states(before) !== states(after);
}

export interface WatchedSession {
  sessionId: string;
  /** Its work item's number, as in W3. */
  number: number;
  status: Exclude<SessionStatus, 'idle'>;
}

/** What went wrong with a work item's last move, and which work item, as in W3. */
export interface ItemFailure {
  number: number;
  message: string;
  /** When it went wrong. */
  at: Date;
}

/**
 * What went wrong with a work item's last move, the first by number whose
 * did. `null` while none's did.
 */
export function firstFailure(
  items: ReadonlyArray<Pick<BoardWorkItem, 'number' | 'failure'>>,
): ItemFailure | null {
  const failing = [...items]
    .sort((a, b) => a.number - b.number)
    .find(item => item.failure !== null);
  return failing?.failure ? {number: failing.number, ...failing.failure} : null;
}

/**
 * The session that says most about the task now: one waiting on the person,
 * else one working, each the first by its work item's number. `null` while
 * every agent is idle.
 */
export function watchedSession(
  items: ReadonlyArray<
    Pick<BoardWorkItem, 'number'> & {
      sessions: ReadonlyArray<{id: string; status: SessionStatus}>;
    }
  >,
): WatchedSession | null {
  const byNumber = [...items].sort((a, b) => a.number - b.number);
  for (const status of ['waiting', 'working'] as const) {
    for (const item of byNumber) {
      const session = item.sessions.find(s => s.status === status);
      if (session) return {sessionId: session.id, number: item.number, status};
    }
  }
  return null;
}

/** When the task, one of its work items or one of its questions last changed. */
export function lastChange(
  task: Pick<Task, 'updatedAt'>,
  items: ReadonlyArray<Pick<WorkItem, 'updatedAt'>>,
  questions: ReadonlyArray<Pick<Question, 'updatedAt'>>,
): Date {
  const times = [task, ...items, ...questions].map(x => x.updatedAt.getTime());
  return new Date(Math.max(...times));
}
