import {ArrowUp, X} from 'lucide-react';
import type {ReactNode} from 'react';
import {IconButton} from '../actions/IconButton';
import {Avatar} from '../marks/Avatar';

export interface QueuedMessageProps {
  /** It waits for you to answer what the agent asked, not only for its turn to end. */
  held?: boolean;
  /** What was said. */
  children: ReactNode;
  /** Stops the agent's turn, and sends this one next. */
  onSendNow: () => unknown;
  /** Drops it: the agent never gets it. */
  onRemove: () => unknown;
}

/**
 * A message of yours that waits for the agent's turn to end, or for your
 * answers, under the conversation: outlined and fainter than one it has, until it is sent.
 */
export function QueuedMessage({
  held = false,
  children,
  onSendNow,
  onRemove,
}: QueuedMessageProps) {
  return (
    <article
      aria-label="You, queued"
      className="flex flex-row-reverse gap-10 py-8 transition duration-180 starting:opacity-0 motion-safe:starting:translate-y-2"
    >
      <Avatar kind="you" label="You" className="opacity-50" />
      <div className="flex max-w-[82%] min-w-0 flex-col gap-6 border border-line px-12 pt-10 pb-12">
        <div className="flex min-w-0 items-center gap-6">
          <span className="shrink-0 text-body font-semibold text-muted">
            You
          </span>
          <span className="min-w-0 truncate text-small text-faint">
            {held ? '· waits for your answers' : '· queued'}
          </span>
          <span className="w-12 flex-1" />
          <IconButton
            icon={ArrowUp}
            label="Send now"
            onClick={onSendNow}
            className="size-20 shrink-0"
          />
          <IconButton
            icon={X}
            label="Remove from the queue"
            onClick={onRemove}
            className="-mr-4 size-20 shrink-0"
          />
        </div>
        <div className="text-message break-words text-muted select-text">
          {children}
        </div>
      </div>
    </article>
  );
}
