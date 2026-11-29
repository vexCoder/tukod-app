import {MotionConfig} from 'motion/react';
import type {ReactNode} from 'react';
import {GLIDE} from '../utils/motion';

/**
 * The design's motion for everything under it that animates with
 * motion/react: its glide by default, and the person's reduced-motion
 * setting kept, so fades stay and movement goes. The app wraps itself in it.
 */
export function MotionProvider({children}: {children: ReactNode}) {
  return (
    <MotionConfig reducedMotion="user" transition={GLIDE}>
      {children}
    </MotionConfig>
  );
}
