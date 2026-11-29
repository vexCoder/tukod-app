import {type ReactNode, useEffect, useRef, useState} from 'react';
import CountUp from '../../bits/CountUp';
import {cn} from '../../utils/cn';
import {DURATION} from '../../utils/motion';

export interface CountProps {
  value: number;
  className?: string;
}

/**
 * A number that ticks to its new value when it changes (React Bits' Count
 * Up), and starts where it is rather than counting up on first show.
 */
export function Count({value, className}: CountProps) {
  const [first] = useState(value);
  return (
    <span className={cn('tabular-nums', className)}>
      <CountUp
        from={first}
        to={value}
        duration={DURATION.slow * 2}
        trigger="load"
      />
    </span>
  );
}

export interface FlashProps {
  /** What it shows; when this changes, it flashes. */
  value: unknown;
  children: ReactNode;
  className?: string;
}

/** A value that flashes once when it changes, fading from the accent. Not on first show. */
export function Flash({value, children, className}: FlashProps) {
  const [times, setTimes] = useState(0);
  const last = useRef(value);
  useEffect(() => {
    if (Object.is(last.current, value)) return;
    last.current = value;
    setTimes(n => n + 1);
  }, [value]);
  return (
    <span
      key={times}
      data-flashed={times > 0 ? '' : undefined}
      className={cn(times > 0 && 'animate-flash', className)}
    >
      {children}
    </span>
  );
}
