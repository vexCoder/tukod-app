import {MotionConfig} from 'motion/react';
import type {ReactNode} from 'react';
import {GLIDE} from '../utils/motion';

export interface MotionProviderProps {
  children: ReactNode;
  /**
   * Whether to keep still: fades stay and movement goes. `null` or left out
   * goes by the system's setting.
   */
  reduceMotion?: boolean | null;
}

/**
 * The design's motion for everything under it that animates with
 * motion/react: its glide by default, and reduced motion kept, so fades
 * stay and movement goes. The app wraps itself in it.
 */
export function MotionProvider({children, reduceMotion}: MotionProviderProps) {
  const reduced =
    reduceMotion === true
      ? 'always'
      : reduceMotion === false
        ? 'never'
        : 'user';
  return (
    <MotionConfig reducedMotion={reduced} transition={GLIDE}>
      {children}
    </MotionConfig>
  );
}
