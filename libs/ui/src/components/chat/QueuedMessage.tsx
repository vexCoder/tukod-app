import {ArrowUp, X} from 'lucide-react';
import type {ReactNode} from 'react';
import {IconButton} from '../actions/IconButton';
import {TextAction} from '../actions/TextAction';
import {Avatar} from '../marks/Avatar';

export interface QueuedMessageProps {
  /** What was said. */
  children: ReactNode;
  /** Stops the agent's turn, and sends this one next. */
  onSendNow: () => unknown;
  /** Drops it: the agent never gets it. */
  onRemove: () => unknown;
}

/**
 * A message of yours that waits for the agent's turn to end, under the
 * conversation: outlined and fainter than one it has, until it is sent.
 */
export function QueuedMessage({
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
          <span className="shrink-0 text-small text-faint">· queued</span>
          <span className="w-12 flex-1" />
          <TextAction
            kind="link"
            icon={ArrowUp}
            onClick={onSendNow}
            className="shrink-0 gap-4 text-small"
          >
            Send now
          </TextAction>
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
