import {motion} from 'motion/react';
import type {ReactNode} from 'react';
import {DURATION, EASE_OUT} from '../utils/motion';

export interface CenteredLayoutProps {
  /** The id of the heading that names it. */
  labelledBy: string;
  /** Behind it, filling the page, like an ambient effect, let through faintly for the words. */
  backdrop?: ReactNode;
  /** Its parts, each centred, top to bottom. */
  children: ReactNode;
}

/**
 * The page area is the window less the top line (48), with no rail beside
 * it: half of that, to sit on the window's centre rather than the page's.
 */
const TO_WINDOW = -24;

/**
 * A page of one welcome, like first launch: its parts centred, 440 wide and
 * 12 apart, on the window's centre, over a faint backdrop, rising
 * in a beat after the page shows (design/tukod.figcraft, Screens › First
 * launch).
 */
export function CenteredLayout({
  labelledBy,
  backdrop,
  children,
}: CenteredLayoutProps) {
  return (
    <div className="relative flex h-full items-center justify-center overflow-hidden">
      {backdrop && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-40 in-data-[theme=wove]:opacity-80"
        >
          {backdrop}
        </div>
      )}
      <motion.section
        aria-labelledby={labelledBy}
        initial={{opacity: 0, y: 8}}
        animate={{opacity: 1, y: 0}}
        transition={{duration: DURATION.slow, ease: EASE_OUT, delay: 0.2}}
        style={{translate: `0 ${TO_WINDOW}px`}}
        className="relative flex w-440 flex-col items-center gap-12 text-center"
      >
        {children}
      </motion.section>
    </div>
  );
}
