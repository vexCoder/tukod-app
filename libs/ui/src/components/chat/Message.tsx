import {Copy} from 'lucide-react';
import type {ReactNode} from 'react';
import {cn} from '../../utils/cn';
import {ContextMenu} from '../actions/ActionMenu';
import {Avatar, type AvatarKind} from '../marks/Avatar';
import {usePart} from './Part';
import {useInThread} from './Thread';

export interface MessageProps {
  /** you: yours, boxed. agent: this chat's agent. board: the board, like a column's instructions. other: another agent, like a work item's. */
  kind: AvatarKind;
  /** Who said it, like `You`, `Claude Code` or `Claude Code on W1`. */
  author: string;
  /** The coding agent that said it, like `claude-code`: its logo is its avatar. */
  agent?: string;
  /** Faint after the name, like `step instructions` or a work item's title. */
  about?: ReactNode;
  /** Where you were when you said it: a WhereTag. */
  where?: ReactNode;
  /** When, like `14:02`. */
  time?: string;
  /** Its agent is still thinking: its avatar breathes. */
  thinking?: boolean;
  /** What was said, as it was written: its right-click menu copies it. */
  markdown?: string;
  /** What was said. */
  children: ReactNode;
  className?: string;
}

/**
 * Something said in a chat or a task's activity. In a chat only yours is
 * boxed; the agent's, the board's and other agents' are open text with an
 * avatar. In a Thread each is a card as wide as the others, its avatar on the
 * thread's line.
 */
export function Message({
  kind,
  author,
  agent,
  about,
  where,
  time,
  thinking,
  markdown,
  children,
  className,
}: MessageProps) {
  const {id} = usePart();
  const inThread = useInThread();
  const yours = kind === 'you';
  const head = (
    <div className="flex min-w-0 items-center gap-6">
      <span
        className={cn(
          'shrink-0 text-body font-semibold',
          kind === 'other' ? 'text-hue-purple' : 'text-fg',
        )}
      >
        {author}
      </span>
      {about && <span className="truncate text-small text-faint">{about}</span>}
      {where}
      <span className="flex-1" />
      {time && <time className="shrink-0 text-caption text-faint">{time}</time>}
    </div>
  );
  const message = (
    <article
      aria-label={`${author}${time ? ` at ${time}` : ''}`}
      className={cn(
        'flex gap-10 transition duration-180 starting:opacity-0 motion-safe:starting:translate-y-2',
        !inThread && 'py-8',
        yours && !inThread && 'flex-row-reverse',
        className,
      )}
    >
      <Avatar
        kind={kind}
        label={author}
        agent={agent}
        thinking={thinking}
        // The line stops short of it.
        className={cn(inThread && 'relative mt-5 ring-5 ring-app')}
      />
      <div
        className={cn(
          'flex min-w-0 flex-col gap-6',
          inThread
            ? cn(
                'flex-1 border border-edge px-12 pt-9 pb-11',
                yours ? 'bg-you' : 'bg-raised',
              )
            : yours
              ? 'max-w-[82%] bg-you px-12 pt-10 pb-12'
              : 'flex-1 pt-4',
        )}
      >
        {head}
        <div
          data-part={id}
          className="text-message break-words text-fg select-text"
        >
          {children}
        </div>
      </div>
    </article>
  );
  if (markdown === undefined) return message;
  return (
    <ContextMenu
      actions={[
        {
          label: 'Copy as Markdown',
          icon: Copy,
          onSelect: () => void navigator.clipboard.writeText(markdown),
        },
      ]}
    >
      {message}
    </ContextMenu>
  );
}
