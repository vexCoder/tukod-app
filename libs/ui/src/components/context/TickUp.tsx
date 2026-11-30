// A number that counts up from nothing as it shows, then ticks to each new
// value, written the way `format` says (React Bits' Count Up, for values
// like "538.4K" that it can't format).
import {animate, useReducedMotionConfig} from 'motion/react';
import {useEffect, useRef, useState} from 'react';
import {DURATION, EASE_OUT} from '../../utils/motion';

export interface TickUpProps {
  value: number;
  /** How a value reads, like `tokensOf` or a percentage. */
  format: (value: number) => string;
  className?: string;
}

/** Counts up as it shows; with reduced motion it shows its value at once. */
export function TickUp({value, format, className}: TickUpProps) {
  const still = useReducedMotionConfig() ?? false;
  const [shown, setShown] = useState(still ? value : 0);
  const from = useRef(still ? value : 0);
  useEffect(() => {
    if (still) {
      setShown(value);
      from.current = value;
      return;
    }
    const counting = animate(from.current, value, {
      duration: DURATION.slow * 2,
      ease: EASE_OUT,
      onUpdate: latest => {
        from.current = latest;
        setShown(latest);
      },
    });
    return () => counting.stop();
  }, [value, still]);
  return (
    <span className={className} data-value={value}>
      {format(shown)}
    </span>
  );
}
