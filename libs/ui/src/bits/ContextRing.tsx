// From React Bits' Context Meter (reactbits.dev, MIT): its ring of ticks,
// on its own. What fills the window opens in tukod's own breakdown.
import {cn} from '../utils/cn';

export interface ContextRingProps {
  /** How much of the window is in use, in whole percent; over 100 is full. */
  share: number;
  /** Near full: its ticks turn orange. */
  full?: boolean;
  size?: number;
  className?: string;
}

/** How many ticks go round it. */
export const TICKS = 16;

/** How many ticks are lit: any use at all lights one. */
export function litOf(share: number): number {
  if (share <= 0) return 0;
  return Math.min(TICKS, Math.max(1, Math.round((share / 100) * TICKS)));
}

/** How full a window is, as a ring of ticks lit one after another. */
export default function ContextRing({
  share,
  full = false,
  size = 16,
  className,
}: ContextRingProps) {
  const lit = litOf(share);
  return (
    <svg
      aria-hidden
      data-ring
      viewBox="0 0 80 80"
      width={size}
      height={size}
      className={cn('shrink-0', className)}
    >
      {Array.from({length: TICKS}, (_, at) => (
        <line
          key={at}
          data-lit={at < lit || undefined}
          x1={40}
          y1={4}
          x2={40}
          y2={22}
          strokeWidth={8}
          transform={`rotate(${(360 * at) / TICKS} 40 40)`}
          style={{transitionDelay: `${at < lit ? at * 12 : 0}ms`}}
          className={cn(
            'transition-[stroke] duration-180 ease-out',
            at >= lit
              ? 'stroke-strong'
              : full
                ? 'stroke-needs-you'
                : 'stroke-fg-soft',
          )}
        />
      ))}
    </svg>
  );
}
