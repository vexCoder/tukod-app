// The design's Animated List (after React Bits'): what is added to a list
// slides in, and what leaves fades out, while the rest glide to make room.
// What is there when the list first shows doesn't move, so a fast load never
// flashes.
import {AnimatePresence, motion} from 'motion/react';
import type {ReactNode} from 'react';
import {DURATION, GLIDE} from '../../utils/motion';

/** A list whose items slide in as they are added. */
export function SlideList({children}: {children: ReactNode}) {
  return <AnimatePresence initial={false}>{children}</AnimatePresence>;
}

export interface SlideInProps {
  children: ReactNode;
  /** The element it is, like `li` in a list. */
  as?: 'div' | 'li';
  className?: string;
}

/** One item of a SlideList; give it a `key` that stays with the item. */
export function SlideIn({children, as = 'div', className}: SlideInProps) {
  const Item = as === 'li' ? motion.li : motion.div;
  return (
    <Item
      layout="position"
      initial={{opacity: 0, y: 8}}
      animate={{opacity: 1, y: 0}}
      exit={{opacity: 0, transition: {duration: DURATION.fast}}}
      transition={GLIDE}
      className={className}
    >
      {children}
    </Item>
  );
}
