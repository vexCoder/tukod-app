import {Ban, TriangleAlert} from 'lucide-react';
import {AnimatePresence, motion} from 'motion/react';
import {useEffect, useRef} from 'react';
import {cn} from '../../utils/cn';
import {DURATION, EASE_IN, EASE_OUT} from '../../utils/motion';
import {Icon} from '../base/Icon';

/** What a move says in the toast. */
export interface BoardToastValue {
  /** Which one it is: a new one replaces the one shown, and starts its time again. */
  id: string;
  /** What happened, like `W4 can't move to In progress: it takes 3 at a time.` */
  text: string;
  /** Faint after it, like `refused by Default`. */
  note?: string;
  /** It did move, and this is only to know. */
  moved?: boolean;
}

export interface BoardToastProps {
  /** The toast to show, or `null` for none. */
  toast: BoardToastValue | null;
  /** Its time is up: drop it. */
  onClose: () => void;
  /** How long it shows, in ms: 4s. */
  duration?: number;
  className?: string;
}

/**
 * A refused move, said once over the board: a ban mark, what happened and
 * who refused it; or a warning of one that went through. It rises in (base) and fades after 4s (fast). Place it at
 * the board's bottom centre.
 */
export function BoardToast({
  toast,
  onClose,
  duration = 4000,
  className,
}: BoardToastProps) {
  const id = toast?.id ?? null;
  const close = useRef(onClose);
  close.current = onClose;
  // A new toast starts its own time; the same one keeps its first.
  useEffect(() => {
    if (id === null) return;
    const timer = setTimeout(() => close.current(), duration);
    return () => clearTimeout(timer);
  }, [id, duration]);
  return (
    <AnimatePresence>
      {toast && (
        <motion.div
          key={toast.id}
          role="status"
          initial={{opacity: 0, y: 8}}
          animate={{
            opacity: 1,
            y: 0,
            transition: {duration: DURATION.base, ease: EASE_OUT},
          }}
          exit={{
            opacity: 0,
            transition: {duration: DURATION.fast, ease: EASE_IN},
          }}
          className={cn(
            'flex max-w-full items-center gap-8 border border-edge bg-raised px-12 py-8 shadow-menu',
            className,
          )}
        >
          <Icon
            icon={toast.moved ? TriangleAlert : Ban}
            size={14}
            className={toast.moved ? 'text-hue-amber' : 'text-failed'}
          />
          <span className="min-w-0 text-body text-fg select-text">
            {toast.text}
          </span>
          {toast.note && (
            <span className="shrink-0 text-small text-faint">{toast.note}</span>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
