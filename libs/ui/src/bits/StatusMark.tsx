// From React Bits' Status Mark (reactbits.dev, MIT), with tukod's own words,
// colours taken from the text around it, and the app's reduced motion.
import {animate, useMotionValue} from 'motion/react';
import {useEffect, useLayoutEffect, useRef} from 'react';
import {cn} from '../utils/cn';
import {DURATION, EASE_OUT, prefersReducedMotion} from '../utils/motion';

/** Not started, being done now, or done. */
export type StatusMarkStatus = 'todo' | 'active' | 'done';

export interface StatusMarkProps {
  status: StatusMarkStatus;
  /** What it means, for screen readers, like `Being done`. */
  label: string;
  size?: 12 | 14 | 16;
  className?: string;
}

const STROKE = 2;
const R = 10 - STROKE / 2;
const ROUND = 2 * Math.PI * R;
/** A ring not started is this many dashes, each filling a bit over half its place. */
const DASHES = 8;
const STEP = ROUND / DASHES;
const DASH = 0.52;
/** How much of the ring the arc going round covers. */
const ARC = 0.68;
const SPIN_SECONDS = 2;

const CHECK = 'M7.6 12.4 L10.6 15.4 L16.4 9.2';

/** The ring's dashes, from the dashed ring (0) to one arc of `arc` of it (1). */
function dashOf(whole: number, arc: number): string {
  const dash = DASH * STEP + (arc * ROUND - DASH * STEP) * whole;
  const gap =
    (1 - DASH) * STEP + ((1 - arc) * ROUND - (1 - DASH) * STEP) * whole;
  return `${Math.max(0, dash)} ${Math.max(0, gap)}`;
}

/**
 * Where something to do is, as one mark that changes shape: a dashed ring,
 * an arc going round, then a whole ring with its check drawn in.
 */
export default function StatusMark({
  status,
  label,
  size = 16,
  className,
}: StatusMarkProps) {
  const ring = useRef<SVGCircleElement>(null);
  const whole = useMotionValue(status === 'todo' ? 0 : 1);
  const arc = useMotionValue(status === 'active' ? ARC : 1);
  const turn = useMotionValue(0);

  useLayoutEffect(() => {
    const draw = () => {
      ring.current?.setAttribute(
        'stroke-dasharray',
        dashOf(whole.get(), arc.get()),
      );
      ring.current?.setAttribute('stroke-dashoffset', String(turn.get()));
    };
    draw();
    const stops = [whole, arc, turn].map(value => value.on('change', draw));
    return () => stops.forEach(stop => stop());
  }, [whole, arc, turn]);

  useEffect(() => {
    const to = {
      whole: status === 'todo' ? 0 : 1,
      arc: status === 'active' ? ARC : 1,
    };
    if (prefersReducedMotion()) {
      whole.jump(to.whole);
      arc.jump(to.arc);
      turn.jump(0);
      return;
    }
    const settle = {duration: DURATION.slow, ease: EASE_OUT};
    const running = [
      animate(whole, to.whole, settle),
      animate(arc, to.arc, settle),
    ];
    if (status === 'active') {
      const from = turn.get();
      running.push(
        animate(turn, [from, from - ROUND], {
          duration: SPIN_SECONDS,
          ease: 'linear',
          repeat: Infinity,
        }),
      );
    } else {
      // On to where a dash starts, so the ring never jumps back.
      running.push(animate(turn, Math.floor(turn.get() / STEP) * STEP, settle));
    }
    return () => running.forEach(motion => motion.stop());
  }, [status, whole, arc, turn]);

  const stroke = {
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: STROKE,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  } as const;
  return (
    <svg
      role="img"
      aria-label={label}
      data-status={status}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={cn('shrink-0 transition-colors duration-180', className)}
    >
      <circle
        {...stroke}
        cx={12}
        cy={12}
        r={R}
        className={cn(
          'transition-opacity duration-180',
          status === 'active' ? 'opacity-20' : 'opacity-0',
        )}
      />
      <circle
        {...stroke}
        ref={ring}
        cx={12}
        cy={12}
        r={R}
        transform="rotate(-90 12 12)"
      />
      {/* Its one dash is as long as itself: pushed out of sight, then drawn in. */}
      <path
        {...stroke}
        d={CHECK}
        pathLength={1}
        strokeDasharray="1 2"
        className={cn(
          'ease-out',
          status === 'done'
            ? 'opacity-100 transition-[stroke-dashoffset] delay-120 duration-260 [stroke-dashoffset:0] motion-reduce:transition-none'
            : 'opacity-0 [stroke-dashoffset:1.05]',
        )}
      />
    </svg>
  );
}
