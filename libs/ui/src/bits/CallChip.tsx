// From React Bits' Call Chip (reactbits.dev, MIT), square and in tukod's
// colours and icons; its fill and shake show only on a call seen running.
import {Check, LoaderCircle, X} from 'lucide-react';
import {type ReactNode, useState} from 'react';
import {Icon} from '../components/base/Icon';
import {cn} from '../utils/cn';

/** What a tool call is doing, or how it ended. */
export type CallStatus = 'running' | 'done' | 'failed';

export interface CallChipProps {
  /** What it does, like `Read`, or what several did, like `Ran 3 commands`. */
  verb?: string;
  /** What it does it to: a path, a search or a command. */
  target?: string;
  status: CallStatus;
  /** More of it, before how it went, like the lines it changed. */
  children?: ReactNode;
}

const GLYPH = {
  running: {
    icon: LoaderCircle,
    tone: 'text-working motion-safe:animate-spin',
  },
  done: {icon: Check, tone: 'text-done'},
  failed: {icon: X, tone: 'text-failed'},
} as const;

const WASH: Record<CallStatus, string> = {
  // It creeps on while the call runs, never saying it's done.
  running:
    'scale-x-90 bg-hover transition-[scale] duration-2500 ease-linear starting:scale-x-0 motion-reduce:scale-x-0 motion-reduce:transition-none',
  // Filled at once, then wiped away downwards.
  done: 'scale-x-100 bg-done/14 [clip-path:inset(100%_0_0_0)] [transition:scale_180ms_var(--ease-out),background-color_120ms,clip-path_260ms_var(--ease-out)_180ms] motion-reduce:transition-none',
  failed:
    'scale-x-100 bg-failed/10 transition-[scale,background-color] duration-180 ease-out motion-reduce:transition-none',
};

/**
 * Tool calls as a chip: what they do, to what, and how it went. While it
 * runs it slowly fills; done, the fill sweeps away; failed, it shakes once.
 */
export default function CallChip({
  verb,
  target,
  status,
  children,
}: CallChipProps) {
  // One already over when it was drawn, as in an old chat, only shows its end.
  const [ran, setRan] = useState(status === 'running');
  if (status === 'running' && !ran) setRan(true);
  const {icon, tone} = GLYPH[status];
  const glyph = (
    <span
      key={status}
      className="inline-flex shrink-0 transition-[opacity,translate,filter] duration-180 starting:opacity-0 motion-safe:starting:translate-y-6 motion-safe:starting:blur-[2px]"
    >
      <Icon icon={icon} label={status} size={12} className={tone} />
    </span>
  );
  return (
    <span
      data-status={status}
      className={cn(
        'relative isolate inline-flex h-20 min-w-0 items-center gap-6 overflow-hidden bg-sheet px-6 text-small',
        status === 'failed' && ran && 'animate-shake',
      )}
    >
      {(ran || status === 'failed') && (
        <span
          aria-hidden
          data-wash
          className={cn(
            'absolute inset-0 -z-10 origin-left [clip-path:inset(0)]',
            WASH[status],
          )}
        />
      )}
      {status === 'running' && glyph}
      {verb && <span className="shrink-0 text-muted">{verb}</span>}
      {target && (
        <span className="truncate font-mono text-fg-soft">{target}</span>
      )}
      {children}
      {status !== 'running' && glyph}
    </span>
  );
}
