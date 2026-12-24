// What several screens read of sessions: the project's chats through the
// query cache, stopping and answering a session, and a session's live stream
// through tRPC's TanStack Query subscription.
import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import {useSubscription} from '@trpc/tanstack-react-query';
import {useRef, useState} from 'react';
import type {
  QueuedMessage,
  SessionEvent,
  SessionStatus,
  SessionUpdate,
  TextChunk,
} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';

export function useChats(projectId: string | null) {
  const trpc = useTRPC();
  return useSuspenseQuery(
    trpc.sessions.listProjectSessions.queryOptions({projectId}),
  );
}

export function useStopSession() {
  const trpc = useTRPC();
  return useMutation(trpc.sessions.stopSession.mutationOptions());
}

export function useAnswerPermission() {
  const trpc = useTRPC();
  return useMutation(trpc.sessions.answerPermission.mutationOptions());
}

/** A session as its stream has told it so far. */
export interface SessionFeed {
  events: SessionEvent[];
  /** The message or thought streaming in now. */
  draft: TextChunk | null;
  status: SessionStatus;
  /** The messages that wait for its turn to end, in order. */
  queued: QueuedMessage[];
}

const EMPTY: SessionFeed = {
  events: [],
  draft: null,
  status: 'idle',
  queued: [],
};

/** After these, no text is streaming in. */
const DRAFT_ENDS = new Set(['message', 'thought', 'stop', 'failed']);

/** The feed with one more update from the stream. */
export function withUpdate(
  feed: SessionFeed,
  update: SessionUpdate,
): SessionFeed {
  switch (update.type) {
    case 'status':
      return {...feed, status: update.status, queued: update.queued};
    case 'text': {
      const {chunk} = update;
      const draft =
        feed.draft?.kind === chunk.kind
          ? {...chunk, text: feed.draft.text + chunk.text}
          : chunk;
      return {...feed, draft};
    }
    case 'event': {
      const {event} = update;
      if (feed.events.some(e => e.id === event.id)) return feed;
      return {
        ...feed,
        events: [...feed.events, event],
        draft: DRAFT_ENDS.has(event.type) ? null : feed.draft,
      };
    }
  }
}

/** What a prompt said, its first line with something on it, trimmed. */
function firstLine(data: unknown): string | null {
  const text = (data as {text?: unknown} | null)?.text;
  if (typeof text !== 'string') return null;
  return (
    text
      .split('\n')
      .map(line => line.trim())
      .find(line => line !== '') ?? null
  );
}

/**
 * A session's log, what streams in, and what its agent is doing, kept
 * current by its stream. Its status goes into the project's chats too, and
 * once a turn ends, what the agent may have changed is asked for again.
 */
export function useSessionFeed(
  sessionId: string | null,
  /** The chats it is one of: a project's, or `null` for those with no project. */
  projectId?: string | null,
): SessionFeed {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [feed, setFeed] = useState<{of: string | null; feed: SessionFeed}>({
    of: sessionId,
    feed: EMPTY,
  });
  // Another session's stream starts afresh.
  const current = feed.of === sessionId ? feed.feed : EMPTY;
  if (feed.of !== sessionId) setFeed({of: sessionId, feed: EMPTY});
  // What the agent was doing when last heard, to see a turn end.
  const was = useRef<{of: string | null; status: SessionStatus | null}>({
    of: null,
    status: null,
  });

  useSubscription(
    trpc.sessions.watchEvents.subscriptionOptions(
      {sessionId: sessionId ?? ''},
      {
        enabled: sessionId !== null,
        onData: update => {
          setFeed(old =>
            old.of === sessionId
              ? {of: sessionId, feed: withUpdate(old.feed, update)}
              : old,
          );
          // Its coding agent refused a turn for want of a login: it is
          // signed out now.
          if (
            update.type === 'event' &&
            update.event.type === 'failed' &&
            (update.event.data as {reason?: unknown} | null)?.reason ===
              'login_required'
          ) {
            void queryClient.invalidateQueries({
              queryKey: trpc.codingAgents.listAgents.pathKey(),
            });
          }
          // A chat is named by its first message, once it is sent.
          if (
            update.type === 'event' &&
            update.event.type === 'prompt' &&
            projectId !== undefined
          ) {
            const title = firstLine(update.event.data);
            queryClient.setQueryData(
              trpc.sessions.listProjectSessions.queryKey({projectId}),
              old =>
                old?.map(chat =>
                  chat.id === sessionId && chat.title === null && title
                    ? {...chat, title}
                    : chat,
                ),
            );
          }
          if (update.type !== 'status') return;
          const before =
            was.current.of === sessionId ? was.current.status : null;
          was.current = {of: sessionId, status: update.status};
          if (
            before !== null &&
            before !== 'idle' &&
            update.status === 'idle'
          ) {
            // The agent may have changed facts, labels or plans on its turn.
            void queryClient.invalidateQueries({
              queryKey: trpc.projects.pathKey(),
            });
            void queryClient.invalidateQueries({
              queryKey: trpc.tasks.pathKey(),
            });
          }
          if (projectId === undefined) return;
          queryClient.setQueryData(
            trpc.sessions.listProjectSessions.queryKey({projectId}),
            old =>
              old?.map(chat =>
                chat.id === sessionId
                  ? {...chat, status: update.status, queued: update.queued}
                  : chat,
              ),
          );
        },
      },
    ),
  );
  return current;
}
