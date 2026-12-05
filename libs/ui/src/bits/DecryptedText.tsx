// After React Bits' Decrypted Text (reactbits.dev): when its text changes,
// the new words play in through scrambled letters, settling left to right.
// The words it first shows are there at once.
import {useEffect, useRef, useState} from 'react';
import {prefersReducedMotion} from '../utils/motion';

const SCRAMBLE =
  'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

/** `text` with its first `settled` letters in place and the rest scrambled. */
export function scrambled(
  text: string,
  settled: number,
  random = Math.random,
): string {
  let out = '';
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at]!;
    out +=
      at < settled || char === ' '
        ? char
        : SCRAMBLE[Math.floor(random() * SCRAMBLE.length)]!;
  }
  return out;
}

export interface DecryptedTextProps {
  text: string;
  /** Milliseconds per letter as it settles. */
  speed?: number;
  className?: string;
}

export default function DecryptedText({
  text,
  speed = 24,
  className,
}: DecryptedTextProps) {
  const [shown, setShown] = useState(text);
  const last = useRef(text);

  useEffect(() => {
    if (last.current === text) return;
    last.current = text;
    if (prefersReducedMotion()) {
      setShown(text);
      return;
    }
    let settled = 0;
    setShown(scrambled(text, settled));
    const timer = setInterval(() => {
      settled += 1;
      if (settled >= text.length) {
        clearInterval(timer);
        setShown(text);
      } else {
        setShown(scrambled(text, settled));
      }
    }, speed);
    return () => clearInterval(timer);
  }, [text, speed]);

  return (
    <span
      data-decrypting={shown === text ? undefined : ''}
      className={className}
    >
      {shown}
    </span>
  );
}
