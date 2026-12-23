// What fills a session's context window, for any agent: its total, a grid
// of one cell per 1%, its rows, what sits outside the window, and the
// agent's own details (design/tukod.figcraft, Components — Context ›
// Context breakdown).
import {Button} from '@ui-sdk/react/button';
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from '@ui-sdk/react/collapsible';
import {ChevronRight, Gauge, LoaderCircle, RefreshCw} from 'lucide-react';
import {type ReactNode, useState} from 'react';
import ShinyText from '../../bits/ShinyText';
import {cn} from '../../utils/cn';
import {useRoleColor} from '../../utils/theme';
import {Icon} from '../base/Icon';
import {
  type Cell,
  CELLS,
  cellsOf,
  type ContextDetailView,
  type ContextReportView,
  type ContextRowView,
  nearFull,
  rowColour,
  shareOf,
  tokensOf,
} from './context';
import {ContextBar, FILL} from './ContextMeter';
import {TickUp} from './TickUp';

/** How many items an open detail group lists before "+ N more". */
export const DETAIL_ITEMS = 6;

export interface ContextBreakdownProps {
  /** Whose context it is, at the end of its head, like "Claude Code on W3" or "Chat 3". */
  who: string;
  /** The last report read, or null if none was. */
  report: ContextReportView | null;
  /** The live total, from the agent's usage updates, if it gave any. */
  live?: {used: number; size: number} | null;
  /** When the report was read, in words, like "3 min ago". */
  readAgo?: string;
  /** Whether the report is old enough to show the live total beside it. */
  stale?: boolean;
  /** Being read now, once the agent's turn ends. */
  reading?: boolean;
  /** The agent was asked and doesn't say what fills its context. */
  totalOnly?: boolean;
  /** Reads the context, or reads it again. */
  onRead?: () => void;
  className?: string;
}

/** A session's context, broken down: 380 wide, raised, edged, without a shadow. */
export function ContextBreakdown({
  who,
  report,
  live = null,
  readAgo,
  stale = false,
  reading = false,
  totalOnly = false,
  onRead,
  className,
}: ContextBreakdownProps) {
  const state = reading
    ? 'reading'
    : totalOnly
      ? 'total-only'
      : report
        ? 'read'
        : 'never-read';
  return (
    <section
      aria-label={`Context of ${who}`}
      data-state={state}
      className={cn(
        // Never taller than the window: its body scrolls, its footer stays.
        'flex max-h-[calc(100vh-64px)] w-380 flex-col overflow-hidden border border-edge bg-raised',
        className,
      )}
    >
      <div
        data-body
        className="flex min-h-0 flex-col gap-14 overflow-y-auto px-16 pt-14 pb-16"
      >
        <header className="flex items-center gap-8">
          <Icon icon={Gauge} size={14} className="text-muted" />
          <h2 className="text-body font-semibold text-fg">Context</h2>
          <span className="ml-auto min-w-0 truncate text-small text-faint">
            {who}
          </span>
        </header>
        {state === 'reading' ? (
          <Grid cells={null} />
        ) : state === 'read' && report ? (
          <Report report={report} />
        ) : (
          <Unread live={live} totalOnly={state === 'total-only'} />
        )}
      </div>
      <footer className="flex shrink-0 items-center gap-8 border-t border-edge bg-sunken px-16 py-10">
        <Footer
          state={state}
          readAgo={readAgo}
          now={stale && live ? shareOf(live.used, live.size) : null}
          onRead={onRead}
        />
      </footer>
    </section>
  );
}

function Footer({
  state,
  readAgo,
  now,
  onRead,
}: {
  state: 'reading' | 'read' | 'never-read' | 'total-only';
  readAgo?: string;
  /** The live share, when the report is old enough to show it beside. */
  now: number | null;
  onRead?: () => void;
}) {
  const faint = useRoleColor('faint');
  const fgSoft = useRoleColor('fg-soft');
  const note = (text: ReactNode, italic = false) => (
    <span
      className={cn(
        'min-w-0 flex-1 truncate text-caption text-faint',
        italic && 'italic',
      )}
    >
      {text}
    </span>
  );
  const action = (icon: typeof Gauge, label: string, strong: boolean) =>
    onRead && (
      <Button
        onClick={onRead}
        className={cn(
          'inline-flex cursor-default items-center gap-6 text-small outline-none hover:text-fg-soft focus-visible:underline',
          strong ? 'font-semibold text-accent-ink' : 'text-muted',
        )}
      >
        <Icon icon={icon} size={12} />
        {label}
      </Button>
    );
  switch (state) {
    case 'reading':
      return (
        <>
          <Icon
            icon={LoaderCircle}
            size={12}
            className="text-working motion-safe:animate-spin"
          />
          {note(
            // React Bits' Shiny Text, while the turn runs on.
            <ShinyText color={faint} shineColor={fgSoft} speed={2.5}>
              Reading, once this turn ends…
            </ShinyText>,
            true,
          )}
        </>
      );
    case 'never-read':
      return (
        <>
          {note('Not read yet')}
          {action(Gauge, 'Read context', true)}
        </>
      );
    case 'total-only':
      return note('Live from its last turn');
    case 'read':
      return (
        <>
          {note(
            now === null ? `Read ${readAgo}` : `Read ${readAgo} · ${now}% now`,
          )}
          {action(RefreshCw, 'Refresh', now !== null)}
        </>
      );
  }
}

/** The share as a big figure, the tokens beside it, and the model if given. */
function Total({
  used,
  size,
  model = null,
}: {
  used: number;
  size: number;
  model?: string | null;
}) {
  const share = shareOf(used, size);
  return (
    <p className="flex items-end gap-10">
      <TickUp
        value={share}
        format={n => `${Math.round(n)}%`}
        className={cn(
          'text-display font-semibold tabular-nums transition-colors duration-180',
          nearFull(share) ? 'text-needs-you' : 'text-fg',
        )}
      />
      <span className="pb-3 text-small text-muted">
        {tokensOf(used)} of {tokensOf(size)} tokens
      </span>
      {model && (
        <span className="ml-auto truncate pb-3 font-mono text-caption text-faint">
          {model}
        </span>
      )}
    </p>
  );
}

function Report({report}: {report: ContextReportView}) {
  const used = report.rows.filter(row => row.kind === 'used');
  const room = report.rows.filter(row => row.kind === 'buffer');
  const free = report.rows.filter(row => row.kind === 'free');
  const outside = report.rows.filter(row => row.kind === 'deferred');
  // The row under the pointer: its cells stay, the others dim.
  const [pointed, setPointed] = useState<string | null>(null);
  return (
    <>
      <Total used={report.used} size={report.size} model={report.model} />
      <Grid cells={cellsOf(report)} pointed={pointed} />
      {report.rows.some(row => row.kind !== 'deferred') && (
        <ul
          aria-label="What fills it"
          onPointerLeave={() => setPointed(null)}
          className="flex flex-col gap-6"
        >
          {used.map((row, place) => (
            <Row
              key={row.name}
              row={row}
              size={report.size}
              mark={<span className={cn('size-8', FILL[rowColour(place)])} />}
              onPoint={() => setPointed(rowColour(place))}
            />
          ))}
          {room.map(row => (
            <Row
              key={row.name}
              row={row}
              size={report.size}
              mark={<span className="size-8 bg-gray-10" />}
              onPoint={() => setPointed('buffer')}
            />
          ))}
          {free.map(row => (
            <Row
              key={row.name}
              row={row}
              size={report.size}
              mark={<span className="size-8 border border-edge" />}
              onPoint={() => setPointed('free')}
            />
          ))}
        </ul>
      )}
      {outside.length > 0 && (
        <section
          aria-label="Outside the window"
          className="flex flex-col gap-6"
        >
          <h3 className="text-caption text-faint">
            Outside the window, loaded when used
          </h3>
          <ul className="flex flex-col gap-6">
            {outside.map(row => (
              <Row
                key={row.name}
                row={row}
                size={report.size}
                faint
                mark={
                  <span className="size-8 border border-dashed border-dash" />
                }
              />
            ))}
          </ul>
        </section>
      )}
      {report.details.length > 0 && (
        <section aria-label="Details" className="flex flex-col gap-6">
          <h3 className="text-caption text-faint">Details</h3>
          {report.details.map((detail, index) => (
            <Detail key={detail.name} detail={detail} open={index === 0} />
          ))}
        </section>
      )}
    </>
  );
}

/** What a cell is of: a used row's colour, the buffer, free space, or not read yet. */
function nameOf(cell: Cell | null): string {
  if (cell === null) return 'reading';
  return cell.kind === 'used' ? cell.colour : cell.kind;
}

/**
 * One 12×12 cell per percent of the window, 20 across: a read fills them
 * cell by cell in the rows' order; while reading they shimmer, unfilled.
 * With a row pointed at, by its colour or kind, the other cells dim, as in
 * React Bits' Context Meter.
 */
function Grid({
  cells,
  pointed = null,
}: {
  cells: Cell[] | null;
  pointed?: string | null;
}) {
  const used = cells?.filter(cell => cell.kind === 'used').length ?? 0;
  return (
    <div
      role="img"
      aria-label={cells ? `${used} of ${CELLS} cells in use` : 'Being read'}
      className="grid w-fit grid-cols-[repeat(20,12px)] gap-4"
    >
      {(cells ?? Array.from({length: CELLS}, () => null)).map((cell, index) => (
        <span
          key={index}
          data-cell={nameOf(cell)}
          data-dim={(pointed !== null && nameOf(cell) !== pointed) || undefined}
          style={{animationDelay: `${index * 4}ms`}}
          className={cn(
            'size-12',
            cell === null
              ? 'bg-chip motion-safe:animate-breathe'
              : cn(
                  // Not opacity: the cell's rising in holds that.
                  'transition-[filter] duration-180 data-dim:[filter:opacity(0.25)] motion-safe:animate-rise-in',
                  cell.kind === 'used'
                    ? FILL[cell.colour]
                    : cell.kind === 'buffer'
                      ? 'bg-gray-10'
                      : 'border border-edge',
                ),
          )}
        />
      ))}
    </div>
  );
}

function Row({
  row,
  size,
  mark,
  faint = false,
  onPoint,
}: {
  row: ContextRowView;
  size: number;
  mark: ReactNode;
  faint?: boolean;
  /** The pointer is on it. */
  onPoint?: () => void;
}) {
  return (
    <li onPointerEnter={onPoint} className="flex h-15 items-center gap-8">
      {mark}
      <span
        className={cn(
          'min-w-0 flex-1 truncate text-small',
          faint ? 'text-faint' : 'text-fg-soft',
        )}
      >
        {row.name}
      </span>
      <TickUp
        value={row.tokens}
        format={tokensOf}
        className="font-mono text-caption text-muted tabular-nums"
      />
      <span className="w-40 text-right text-caption text-faint tabular-nums">
        {shareOf(row.tokens, size)}%
      </span>
    </li>
  );
}

function Detail({detail, open}: {detail: ContextDetailView; open: boolean}) {
  const total = detail.items.reduce((sum, item) => sum + item.tokens, 0);
  const shown = detail.items.slice(0, DETAIL_ITEMS);
  const more = detail.items.length - shown.length;
  return (
    <Collapsible defaultOpen={open} className="flex flex-col gap-4">
      <CollapsibleTrigger className="group flex w-full cursor-default items-center gap-8 outline-none focus-visible:underline">
        <Icon
          icon={ChevronRight}
          size={12}
          className="text-faint transition-transform duration-180 group-data-open:rotate-90"
        />
        <span className="truncate text-small text-fg-soft">{detail.name}</span>
        <span className="text-caption text-faint tabular-nums">
          {detail.items.length}
        </span>
        <span className="ml-auto font-mono text-caption text-faint tabular-nums">
          {tokensOf(total)}
        </span>
      </CollapsibleTrigger>
      <CollapsiblePanel className="overflow-hidden transition-[height] duration-180 ease-out data-ending-style:h-0 data-starting-style:h-0">
        <ul className="flex flex-col gap-4 pt-2 pb-4 pl-20">
          {shown.map(item => (
            <li
              key={`${item.from}/${item.name}`}
              className="flex items-center gap-8"
            >
              <span className="min-w-0 truncate font-mono text-caption text-fg-soft">
                {item.name}
              </span>
              {item.from && (
                <span className="min-w-0 truncate text-caption text-faint">
                  {item.from}
                </span>
              )}
              <span className="ml-auto font-mono text-caption text-faint tabular-nums">
                {tokensOf(item.tokens)}
              </span>
            </li>
          ))}
          {more > 0 && (
            <li className="text-caption text-faint">+ {more} more</li>
          )}
        </ul>
      </CollapsiblePanel>
    </Collapsible>
  );
}

/** Not read, or the agent can't say: its live total and bar, and why to read it. */
function Unread({
  live,
  totalOnly,
}: {
  live: {used: number; size: number} | null;
  totalOnly: boolean;
}) {
  return (
    <>
      {live && (
        <>
          <Total used={live.used} size={live.size} />
          <ContextBar used={live.used} size={live.size} />
        </>
      )}
      <p className="text-small leading-[1.4] text-muted">
        {totalOnly
          ? 'This agent doesn’t say what fills its context. Its total comes with every turn.'
          : 'This is its total from the last turn. Read it to see what fills it: reading waits for a running turn to end, and adds nothing to the chat.'}
      </p>
    </>
  );
}
