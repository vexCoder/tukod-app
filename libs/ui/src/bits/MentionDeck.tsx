// From React Bits' Mention Deck (reactbits.dev, MIT): its list and gliding
// highlight, square. What is typed stays in the message, as plain words.
import {CornerDownLeft} from 'lucide-react';
import {motion} from 'motion/react';
import {type ReactNode, useEffect, useId, useRef} from 'react';
import {Icon} from '../components/base/Icon';
import {cn} from '../utils/cn';
import {GLIDE, prefersReducedMotion} from '../utils/motion';

/** An agent or a task that can be named in a message. */
export interface Mention {
  id: string;
  name: string;
  /** A task's key, like TUK-9, before its title: it is what names it. */
  key?: string;
  /** Before the name, like the logo of what it runs on. */
  icon?: ReactNode;
  /** Faint, at the end, like `Running`. */
  note?: string;
}

export interface MentionDeckProps {
  /** The list's own id, for what is typed in to point at it. */
  id: string;
  /** What is listed, like `Agents to ask`. */
  label?: string;
  mentions: readonly Mention[];
  /** The one Enter picks, by its place. */
  active: number;
  onActive: (at: number) => void;
  onPick: (mention: Mention) => void;
  className?: string;
}

/** A row's id, for what is typed in to say which one Enter picks. */
export const mentionId = (deck: string, at: number) => `${deck}-${at}`;

/** Whom an `@` could name, over where it is typed: arrows or the pointer light one. */
export default function MentionDeck({
  id,
  label = 'Agents to ask',
  mentions,
  active,
  onActive,
  onPick,
  className,
}: MentionDeckProps) {
  const pill = useId();
  const list = useRef<HTMLDivElement>(null);
  const still = prefersReducedMotion();

  useEffect(() => {
    list.current?.children[active]?.scrollIntoView({block: 'nearest'});
  }, [active]);

  return (
    <div
      ref={list}
      id={id}
      role="listbox"
      aria-label={label}
      // The message keeps the focus.
      onMouseDown={event => event.preventDefault()}
      className={cn(
        'z-20 flex max-h-200 w-240 flex-col overflow-y-auto border border-edge bg-raised p-4 shadow-menu transition-[opacity,translate] duration-180 ease-out starting:opacity-0 motion-safe:starting:translate-y-4',
        className,
      )}
    >
      {mentions.map((mention, at) => (
        <div
          key={mention.id}
          id={mentionId(id, at)}
          role="option"
          aria-selected={at === active}
          onPointerMove={() => {
            if (at !== active) onActive(at);
          }}
          onClick={() => onPick(mention)}
          className="relative isolate flex h-28 shrink-0 cursor-default items-center gap-8 px-10 text-body text-fg-soft aria-selected:text-fg"
        >
          {at === active && (
            <motion.span
              aria-hidden
              layoutId={still ? undefined : pill}
              transition={GLIDE}
              className="absolute inset-0 -z-10 bg-hover"
            />
          )}
          {mention.icon}
          {mention.key && (
            <span className="w-48 shrink-0 font-mono text-small text-faint">
              {mention.key}
            </span>
          )}
          <span className="min-w-0 truncate">{mention.name}</span>
          <span className="flex-1" />
          {mention.note && (
            <span className="shrink-0 text-caption text-faint">
              {mention.note}
            </span>
          )}
          {at === active && (
            <Icon
              icon={CornerDownLeft}
              size={12}
              className="shrink-0 text-faint"
            />
          )}
        </div>
      ))}
    </div>
  );
}
