// Many sessions' streams at once, as a board or a work item reads its
// agents' sessions. Each session's stream is the chat's own hook, kept by a
// part of its own, so a session coming or going leaves the others be.
import {type ReactNode, useCallback, useEffect, useState} from 'react';
import {type SessionFeed, useSessionFeed} from '@/features/chats/api/chats';

type Report = (sessionId: string, feed: SessionFeed | null) => void;

/** Listens to one session's stream, and says what it has told so far. */
function FeedOf({sessionId, onFeed}: {sessionId: string; onFeed: Report}) {
  const feed = useSessionFeed(sessionId);
  useEffect(() => onFeed(sessionId, feed), [sessionId, feed, onFeed]);
  useEffect(() => () => onFeed(sessionId, null), [sessionId, onFeed]);
  return null;
}

export interface SessionFeeds {
  /** What each session's stream has told so far, by its id. */
  feeds: Readonly<Record<string, SessionFeed>>;
  /** The parts that listen: render them anywhere under the screen. */
  listeners: ReactNode;
}

/** The streams of the sessions given, each kept current. */
export function useSessionFeeds(sessionIds: readonly string[]): SessionFeeds {
  const [feeds, setFeeds] = useState<Record<string, SessionFeed>>({});
  const onFeed = useCallback<Report>((sessionId, feed) => {
    setFeeds(old => {
      if (feed === null) {
        if (!(sessionId in old)) return old;
        const {[sessionId]: _gone, ...rest} = old;
        return rest;
      }
      return old[sessionId] === feed ? old : {...old, [sessionId]: feed};
    });
  }, []);
  const listeners = sessionIds.map(id => (
    <FeedOf key={id} sessionId={id} onFeed={onFeed} />
  ));
  return {feeds, listeners};
}
