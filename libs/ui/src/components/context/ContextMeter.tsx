// How full a session's context window is, at a glance: a thin bar, or a ring
// in the chat's header, and its figure, orange from 85% (design/tukod.figcraft, Components — Context ›
// Context bar, Context chip).
import {Popover, PopoverContent, PopoverTrigger} from '@ui-sdk/react/popover';
import {Gauge} from 'lucide-react';
import {type ReactNode, useState} from 'react';
import ContextRing from '../../bits/ContextRing';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';
import {Count} from '../marks/Count';
import {nearFull, type RowColour, type Segment, shareOf} from './context';

/** Each row colour as a fill (styles.css). */
export const FILL: Record<RowColour, string> = {
  gray: 'bg-hue-gray',
  blue: 'bg-hue-blue',
  purple: 'bg-hue-purple',
  pink: 'bg-hue-pink',
  amber: 'bg-hue-amber',
  indigo: 'bg-hue-indigo',
  teal: 'bg-hue-teal',
  green: 'bg-hue-green',
  orange: 'bg-hue-orange',
  red: 'bg-hue-red',
};

export interface ContextBarProps {
  used: number;
  size: number;
  /** A read report's segments, one per used row then the buffer; without them, one muted segment. */
  segments?: readonly Segment[];
  className?: string;
}

/**
 * A 4-high bar as wide as its place, on the chip's track: a read report's
 * rows in their colours then the buffer, or the live total in one muted
 * segment. From 85% it is one orange segment. Free space is the bare track.
 */
export function ContextBar({used, size, segments, className}: ContextBarProps) {
  const share = shareOf(used, size);
  const full = nearFull(share);
  const shown: readonly Segment[] | null = full ? null : (segments ?? null);
  return (
    <span
      aria-hidden
      data-bar
      className={cn('flex h-4 w-full overflow-hidden bg-chip', className)}
    >
      {shown ? (
        shown.map((segment, index) => (
          <span
            key={index}
            data-segment={segment.kind === 'used' ? segment.colour : 'buffer'}
            className={cn(
              'h-full min-w-1 shrink-0 transition-[width] duration-180 ease-out',
              segment.kind === 'used' ? FILL[segment.colour] : 'bg-gray-10',
            )}
            style={{width: `${segment.share}%`}}
          />
        ))
      ) : (
        <span
          data-segment={full ? 'full' : 'live'}
          className={cn(
            'h-full shrink-0 transition-[width,background-color] duration-180 ease-out',
            full ? 'bg-needs-you' : 'bg-muted',
          )}
          style={{width: `${Math.min(share, 100)}%`}}
        />
      )}
    </span>
  );
}

export interface ContextFigureProps {
  used: number;
  size: number;
  /** The chip's quieter figure: smaller and muted. */
  quiet?: boolean;
  className?: string;
}

/** The share in use, ticking to each new one, fading to orange from 85%. */
export function ContextFigure({
  used,
  size,
  quiet = false,
  className,
}: ContextFigureProps) {
  const share = shareOf(used, size);
  return (
    <span
      data-figure
      className={cn(
        'tabular-nums transition-colors duration-180',
        quiet ? 'text-caption' : 'text-small',
        nearFull(share) ? 'text-needs-you' : quiet ? 'text-muted' : 'text-fg',
        className,
      )}
    >
      <Count value={share} />%
    </span>
  );
}

export interface ContextMeterProps {
  /** How full the window is; null while nothing is known yet. */
  usage: {used: number; size: number} | null;
  className?: string;
}

/**
 * A ring of ticks and the quiet figure beside it, as in the chat's header; a
 * faint gauge and a dash while nothing is known.
 */
export function ContextMeter({usage, className}: ContextMeterProps) {
  if (!usage) {
    return (
      <span
        role="meter"
        aria-label="Context"
        aria-valuetext="Not known yet"
        className={cn(
          'inline-flex items-center gap-6 text-caption text-faint',
          className,
        )}
      >
        <Icon icon={Gauge} size={12} />—
      </span>
    );
  }
  const share = shareOf(usage.used, usage.size);
  return (
    <span
      role="meter"
      aria-label="Context"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.min(share, 100)}
      aria-valuetext={`${share}% used`}
      className={cn('inline-flex items-center gap-6', className)}
    >
      <ContextRing share={share} full={nearFull(share)} />
      <ContextFigure used={usage.used} size={usage.size} quiet />
    </span>
  );
}

export interface ContextChipProps extends ContextMeterProps {
  /** The breakdown it drops below its header, a ContextBreakdown. */
  breakdown: ReactNode;
  /** Whether the breakdown is open, when kept by its owner. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

/**
 * The meter as a button, hugging it, in a header like the chat dock's.
 * Pressed, it drops its breakdown 6 below that header, 12 in from its end.
 */
export function ContextChip({
  usage,
  breakdown,
  open,
  onOpenChange,
  className,
}: ContextChipProps) {
  const [chip, setChip] = useState<HTMLButtonElement | null>(null);
  const header = chip?.closest('header') ?? chip;
  return (
    <Popover open={open} onOpenChange={next => onOpenChange?.(next)}>
      <PopoverTrigger
        ref={setChip}
        aria-label={
          usage
            ? `Context, ${shareOf(usage.used, usage.size)}% used`
            : 'Context, not known yet'
        }
        className={cn(
          'inline-flex cursor-default items-center outline-none focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent-ink',
          className,
        )}
      >
        <ContextMeter usage={usage} />
      </PopoverTrigger>
      <PopoverContent
        anchor={header}
        side="bottom"
        align="end"
        sideOffset={6}
        alignOffset={12}
        className="z-20 outline-none transition-[opacity,translate] duration-180 ease-out data-ending-style:opacity-0 data-ending-style:duration-120 data-ending-style:ease-in data-starting-style:opacity-0 motion-safe:data-starting-style:-translate-y-4"
      >
        {breakdown}
      </PopoverContent>
    </Popover>
  );
}
