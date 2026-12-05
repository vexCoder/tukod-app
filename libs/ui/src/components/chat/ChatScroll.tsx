import {Button} from '@ui-sdk/react/button';
import {ArrowDown} from 'lucide-react';
import {type ReactNode, useEffect, useRef, useState} from 'react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';

/** How near the bottom still counts as at it, in pixels. */
const NEAR = 24;

export interface ChatScrollProps {
  /** The messages and events, oldest first. */
  children: ReactNode;
  /** Its name, like `Chat 3`. */
  label: string;
  className?: string;
}

/**
 * A chat's messages and events. It stays on the newest while you are at the
 * bottom; scrolled up, it stays put and offers a way back to the latest.
 */
export function ChatScroll({children, label, className}: ChatScrollProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const [away, setAway] = useState(false);

  useEffect(() => {
    const el = scroller.current;
    const inner = content.current;
    if (!el || !inner) return undefined;
    el.scrollTop = el.scrollHeight;
    const follow = new ResizeObserver(() => {
      if (atBottom.current) el.scrollTop = el.scrollHeight;
    });
    follow.observe(inner);
    return () => follow.disconnect();
  }, []);

  return (
    <div className={cn('relative flex min-h-0 flex-1 flex-col', className)}>
      <div
        ref={scroller}
        role="log"
        aria-label={label}
        onScroll={event => {
          const el = event.currentTarget;
          const bottom =
            el.scrollHeight - el.scrollTop - el.clientHeight < NEAR;
          atBottom.current = bottom;
          setAway(!bottom);
        }}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        <div ref={content} className="flex flex-col gap-12 px-14 pt-16 pb-56">
          {children}
        </div>
      </div>
      {away && (
        <Button
          onClick={() => {
            const el = scroller.current;
            if (el) el.scrollTo({top: el.scrollHeight, behavior: 'smooth'});
          }}
          className="absolute bottom-12 left-1/2 flex -translate-x-1/2 cursor-default items-center gap-6 border border-edge bg-raised px-10 py-4 text-small text-fg-soft shadow-dialog outline-none hover:text-fg focus-visible:outline-1 focus-visible:outline-accent-ink"
        >
          <Icon icon={ArrowDown} size={12} />
          Latest
        </Button>
      )}
    </div>
  );
}
