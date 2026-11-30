// The design's Animated List (after React Bits'): what is added to a list
// slides in, and what leaves fades out, while the rest glide to make room.
// What is there when the list first shows doesn't move, so a fast load never
// flashes.
import {AnimatePresence, motion} from 'motion/react';
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {DURATION, GLIDE} from '../../utils/motion';

/** Whether the list around is still showing for the first time. */
const FirstShow = createContext<{readonly current: boolean} | null>(null);

/** A list whose items slide in as they are added. */
export function SlideList({children}: {children: ReactNode}) {
  const first = useRef(true);
  useEffect(() => {
    first.current = false;
  }, []);
  return (
    <FirstShow.Provider value={first}>
      <AnimatePresence initial={false}>{children}</AnimatePresence>
    </FirstShow.Provider>
  );
}

/**
 * Whether something plays its own entering motion, like a fade: not when it
 * shows with its SlideList at first, which doesn't move, but when it comes
 * after, like an item added or one back from its editor. Outside a SlideList,
 * always.
 */
export function useEntering(): boolean {
  const first = useContext(FirstShow);
  const [entering] = useState(() => first?.current !== true);
  return entering;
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
