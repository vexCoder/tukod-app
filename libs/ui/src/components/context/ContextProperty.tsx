// A work item's Context property: one entry per session working it, each
// with its share, a bar, and when it was read; picking one opens its
// breakdown over the page, beside the properties (design/tukod.figcraft,
// Components — Context › Context property).
import {Button} from '@ui-sdk/react/button';
import {Popover, PopoverContent, PopoverTrigger} from '@ui-sdk/react/popover';
import {type ReactNode, useState} from 'react';
import {cn} from '../../utils/cn';
import {type ContextReportView, segmentsOf, shareOf} from './context';
import {ContextBar, ContextFigure} from './ContextMeter';

/**
 * How far left of the property its breakdown's right edge sits: the
 * properties panel's own padding (SplitLayout's side), then 12 more.
 */
export const BESIDE = 20 + 12;

export interface ContextEntry {
  /** The session's id. */
  id: string;
  /** Whose context, like "In progress · Claude Code on W3". */
  who: string;
  /** How full its window is, from the agent's live total or its last report; null while unknown. */
  usage: {used: number; size: number} | null;
  /** Its last report, whose rows colour the bar. */
  report?: ContextReportView | null;
  /** When its context was read, like "read 3 min ago"; null while it never was. */
  read: string | null;
}

export interface ContextPropertyProps {
  entries: readonly ContextEntry[];
  /** The entry whose breakdown is open. */
  picked?: string | null;
  /** Opens an entry's breakdown, or closes it with null. */
  onPick: (id: string | null) => void;
  /** Reads an entry's context, the first time. */
  onRead: (id: string) => void;
  /** An entry's breakdown, a ContextBreakdown. */
  breakdown: (id: string) => ReactNode;
  className?: string;
}

/**
 * The property, its label then each session's context. Picking an entry
 * slides its breakdown out beside the properties, over the page, its top
 * level with the property's.
 */
export function ContextProperty({
  entries,
  picked = null,
  onPick,
  onRead,
  breakdown,
  className,
}: ContextPropertyProps) {
  const [property, setProperty] = useState<HTMLElement | null>(null);
  return (
    <section
      ref={setProperty}
      aria-label="Context"
      className={cn('flex flex-col gap-2', className)}
    >
      <h3 className="text-caption text-faint">Context</h3>
      {entries.map(entry => (
        <div
          key={entry.id}
          className={cn(
            'relative -mx-8 flex flex-col gap-6 px-8 py-6',
            picked === entry.id && 'bg-hover',
          )}
        >
          <Popover
            open={picked === entry.id}
            onOpenChange={open => onPick(open ? entry.id : null)}
          >
            <PopoverTrigger
              aria-label={`${entry.who}${entry.usage ? `, ${shareOf(entry.usage.used, entry.usage.size)}% used` : ''}`}
              className="flex cursor-default flex-col gap-6 text-left outline-none after:absolute after:inset-0 focus-visible:after:outline-1 focus-visible:after:outline-accent-ink"
            >
              <span className="flex items-baseline gap-8">
                <span className="min-w-0 flex-1 truncate text-small text-fg-soft">
                  {entry.who}
                </span>
                {entry.usage && (
                  <ContextFigure
                    used={entry.usage.used}
                    size={entry.usage.size}
                  />
                )}
              </span>
              {entry.usage && (
                <ContextBar
                  used={entry.usage.used}
                  size={entry.usage.size}
                  segments={entry.report ? segmentsOf(entry.report) : undefined}
                />
              )}
            </PopoverTrigger>
            <PopoverContent
              anchor={property}
              side="left"
              align="start"
              sideOffset={BESIDE}
              className="z-20 outline-none transition-[opacity,translate] duration-180 ease-out data-ending-style:opacity-0 data-ending-style:duration-120 data-ending-style:ease-in data-starting-style:opacity-0 motion-safe:data-starting-style:translate-x-4"
            >
              {breakdown(entry.id)}
            </PopoverContent>
          </Popover>
          <p className="flex items-center gap-8 text-caption text-faint">
            {entry.read ?? (
              <>
                <span className="flex-1">not read yet</span>
                <Button
                  onClick={() => onRead(entry.id)}
                  className="relative z-1 cursor-default text-muted outline-none hover:text-fg-soft focus-visible:underline"
                >
                  Read
                </Button>
              </>
            )}
          </p>
        </div>
      ))}
    </section>
  );
}
