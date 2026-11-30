// A work item's story: what all its sessions logged, as one log. Its agents
// may work in several sessions (its own, and ones its columns keep), but the
// person reads them as one story, as the board's agents do.
import type {
  BoardWorkItem,
  SessionEvent,
  SessionStatus,
  TextChunk,
} from '@/lib/api';

/** One session's log, as its stream has told it so far. */
export interface SessionLog {
  events: readonly SessionEvent[];
  /** The message or thought streaming in now. */
  draft: TextChunk | null;
  status: SessionStatus;
}

export interface Story {
  /** Every session's events, oldest first. */
  events: SessionEvent[];
  /** What streams in now, from the session whose agent is on a turn. */
  draft: TextChunk | null;
}

/**
 * The sessions' logs as one, given oldest session first: by when each event
 * happened, then by session, then by its place in its session, as the
 * backend orders a work item's story.
 */
export function storyOf(logs: readonly SessionLog[]): Story {
  const events = logs
    .flatMap((log, session) => log.events.map(event => ({event, session})))
    .sort(
      (a, b) =>
        a.event.createdAt.getTime() - b.event.createdAt.getTime() ||
        a.session - b.session ||
        a.event.seq - b.event.seq,
    )
    .map(({event}) => event);
  const draft =
    [...logs].reverse().find(log => log.status !== 'idle' && log.draft)
      ?.draft ?? null;
  return {events, draft};
}

/** What a session's stream has told so far: its events and the text streaming in. */
export interface HeardFeed {
  events: readonly SessionEvent[];
  draft: TextChunk | null;
}

/**
 * Each of the work item's sessions as a log, oldest first: what its stream
 * told, if it has, and what its agent is doing, as the board last said.
 */
export function logsOf(
  item: Pick<BoardWorkItem, 'sessions'>,
  feeds: Readonly<Record<string, HeardFeed>>,
): SessionLog[] {
  return item.sessions.map(session => ({
    events: feeds[session.id]?.events ?? [],
    draft: feeds[session.id]?.draft ?? null,
    status: session.status,
  }));
}
