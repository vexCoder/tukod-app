// Words that cross-fade to their new ones when they change, as a fact's
// value does once it is saved, and a label's name once it is renamed. They
// stand still on first show, unless they are new there.
import {DURATION, EASE_OUT, cn} from '@tukod/ui';
import {AnimatePresence, motion} from 'motion/react';

export function CrossFade({
  text,
  appear = false,
  className,
}: {
  text: string;
  /** They were just saved in an editor that closed: they fade in as they show. */
  appear?: boolean;
  className?: string;
}) {
  return (
    <span className={cn('relative inline-grid min-w-0', className)}>
      <AnimatePresence initial={appear} mode="popLayout">
        <motion.span
          key={text}
          initial={{opacity: 0}}
          animate={{opacity: 1}}
          exit={{opacity: 0}}
          transition={{duration: DURATION.base, ease: EASE_OUT}}
          className="col-start-1 row-start-1 truncate"
        >
          {text}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
