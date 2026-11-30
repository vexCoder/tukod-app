import {motion} from 'motion/react';
import type {ReactNode} from 'react';
import {DURATION, EASE_OUT} from '../utils/motion';

export interface CenteredLayoutProps {
  /** The id of the heading that names it. */
  labelledBy: string;
  /** Behind it, filling the page, like an ambient effect. */
  backdrop?: ReactNode;
  /** Its parts, each centred, top to bottom. */
  children: ReactNode;
}

/**
 * A page of one welcome, like first launch: its parts centred across, a way
 * down the page, rising in a beat after the page shows
 * (design/tukod.figcraft, Screens › First launch).
 */
export function CenteredLayout({
  labelledBy,
  backdrop,
  children,
}: CenteredLayoutProps) {
  return (
    <div className="relative h-full overflow-hidden">
      {backdrop && (
        <div aria-hidden className="pointer-events-none absolute inset-0">
          {backdrop}
        </div>
      )}
      <motion.section
        aria-labelledby={labelledBy}
        initial={{opacity: 0, y: 8}}
        animate={{opacity: 1, y: 0}}
        transition={{duration: DURATION.slow, ease: EASE_OUT, delay: 0.2}}
        className="relative flex flex-col items-center gap-12 px-48 pt-218 text-center"
      >
        {children}
      </motion.section>
    </div>
  );
}
