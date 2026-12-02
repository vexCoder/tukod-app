import {useState} from 'react';
import CountUp from '../../bits/CountUp';
import {cn} from '../../utils/cn';
import {DURATION} from '../../utils/motion';

export interface LineCountProps {
  value: number;
  className?: string;
}

/**
 * A count of lines with its thousands marked, `1,315`, that ticks to its
 * new value when it changes (fast), starting where it is on first show.
 */
export function LineCount({value, className}: LineCountProps) {
  const [first] = useState(value);
  return (
    <span className={cn('tabular-nums', className)}>
      <CountUp
        from={first}
        to={value}
        duration={DURATION.fast}
        separator=","
        trigger="load"
      />
    </span>
  );
}

export interface PlusMinusProps {
  added: number;
  removed: number;
  className?: string;
}

/** Lines added and removed, in Iosevka 11: `+62` green, `−4` red. */
export function PlusMinus({added, removed, className}: PlusMinusProps) {
  return (
    <span
      data-plus-minus
      className={cn(
        'inline-flex shrink-0 gap-6 font-mono text-caption whitespace-nowrap',
        className,
      )}
    >
      <span className="text-done">
        +<LineCount value={added} />
      </span>
      <span className="text-failed">
        −<LineCount value={removed} />
      </span>
    </span>
  );
}

export interface DiffTotalsProps {
  files: number;
  added: number;
  removed: number;
  className?: string;
}

/** How much changed, faint: `3 files · +1,247 −418`. */
export function DiffTotals({
  files,
  added,
  removed,
  className,
}: DiffTotalsProps) {
  return (
    <span className={cn('text-small whitespace-nowrap text-faint', className)}>
      <LineCount value={files} /> {files === 1 ? 'file' : 'files'} · +
      <LineCount value={added} /> −<LineCount value={removed} />
    </span>
  );
}

export interface UpdatingProps {
  /** What follows the dot, like `updating as agents work`. */
  children: string;
  /** caption (11): the window bar's. small (12): a head's. */
  size?: 'caption' | 'small';
  className?: string;
}

/** An agent is working on what this shows: a breathing amber dot, and what it says. */
export function Updating({children, size = 'small', className}: UpdatingProps) {
  return (
    <span
      data-updating
      className={cn(
        'inline-flex min-w-0 items-center gap-6 text-muted transition-opacity duration-180 starting:opacity-0',
        size === 'caption' ? 'text-caption' : 'text-small',
        className,
      )}
    >
      <span
        aria-hidden
        className="size-6 shrink-0 animate-breathe rounded-full bg-working"
      />
      <span className="min-w-0">{children}</span>
    </span>
  );
}
