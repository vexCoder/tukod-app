// After React Bits' Split Text (reactbits.dev), with motion instead of GSAP:
// its words come in one after another, rising a little, once.
import {motion} from 'motion/react';
import {DURATION, EASE_OUT} from '../utils/motion';

export interface SplitTextProps {
  text: string;
  /** Seconds between one word and the next. */
  stagger?: number;
  /** Seconds before the first. */
  delay?: number;
  className?: string;
}

export default function SplitText({
  text,
  stagger = 0.06,
  delay = 0,
  className,
}: SplitTextProps) {
  const words = text.split(' ');
  return (
    <span className={className}>
      {words.map((word, at) => (
        <motion.span
          // The words are the text's own, in order; they never move.
          key={at}
          className="inline-block whitespace-pre"
          initial={{opacity: 0, y: '0.4em'}}
          animate={{opacity: 1, y: 0}}
          transition={{
            duration: DURATION.slow,
            ease: EASE_OUT,
            delay: delay + at * stagger,
          }}
        >
          {at < words.length - 1 ? `${word} ` : word}
        </motion.span>
      ))}
    </span>
  );
}
