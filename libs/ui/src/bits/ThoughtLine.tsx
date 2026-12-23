// From React Bits' Thought Line (reactbits.dev, MIT), its label and timer
// only: the chat's own line holds its icon and opens the thought.
import {cn} from '../utils/cn';

export interface ThoughtLineProps {
  /** The agent is thinking now. */
  working: boolean;
  /** How long it has, or did, like `4s`. */
  took?: string;
}

/**
 * How long an agent has been thinking, or thought: “Thinking…” shimmers with
 * its time beside it, then settles into “Thought for 4s”.
 */
export default function ThoughtLine({working, took}: ThoughtLineProps) {
  return (
    <span
      key={String(working)}
      data-working={working || undefined}
      className="inline-flex min-w-0 items-center gap-6 text-small transition-[opacity,filter] duration-260 ease-out starting:opacity-0 motion-safe:starting:blur-[2px]"
    >
      <span
        className={cn(
          working
            ? 'animate-shimmer bg-[linear-gradient(100deg,var(--color-muted)_30%,var(--color-fg)_50%,var(--color-muted)_70%)] bg-size-[250%_100%] bg-clip-text font-semibold text-transparent'
            : 'text-faint italic',
        )}
      >
        {working
          ? 'Thinking…'
          : took === undefined
            ? 'Thought'
            : `Thought for ${took}`}
      </span>
      {working && took !== undefined && (
        <span className="shrink-0 bg-chip px-4 font-mono text-caption text-muted tabular-nums">
          {took}
        </span>
      )}
    </span>
  );
}
