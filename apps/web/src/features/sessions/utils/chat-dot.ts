import type {SessionEvent, SessionStatus} from '@/lib/api';

/** The Chat toggle's dot: a new reply, the chat waiting on you, or none. */
export type ChatDot = 'reply' | 'waiting' | null;

export interface ChatDotInput {
  /** The dock is open: you see the chat, so there is no dot. */
  open: boolean;
  /** What the chat's agent is doing now. */
  status: SessionStatus;
  /** The chat's log, as its stream has told it. */
  events: ReadonlyArray<Pick<SessionEvent, 'type' | 'createdAt'>>;
  /**
   * When you last saw the chat, in ms: as the dock closed, or as the app
   * first showed it closed. `undefined` until known.
   */
  seenAt: number | undefined;
}

/**
 * The dot on the Chat toggle while the dock is closed: orange while the chat
 * waits on you, otherwise a new reply's when its agent said something after
 * you last saw it.
 */
export function chatDotOf({
  open,
  status,
  events,
  seenAt,
}: ChatDotInput): ChatDot {
  if (open) return null;
  if (status === 'waiting') return 'waiting';
  if (seenAt === undefined) return null;
  const replied = events.some(
    e => e.type === 'message' && new Date(e.createdAt).getTime() > seenAt,
  );
  return replied ? 'reply' : null;
}
