import {CircleDashed, GitCompare, LoaderCircle} from 'lucide-react';
import {type KeyboardEvent, type ReactNode, useRef} from 'react';
import {Icon} from '../base/Icon';
import {type ColumnColor, ColumnMark} from '../marks/ColumnMark';
import {PlusMinus} from './DiffMarks';

/** A row of the list: the whole task, a work item by number, or what no work item made. */
export type ChangesListPick = 'whole' | 'loose' | number;

export interface ChangesListItem {
  number: number;
  title: string;
  /** Its agent is working on it now. */
  working: boolean;
  /** The board column it is in. */
  column: {name: string; color: ColumnColor} | null;
  added: number;
  removed: number;
  /** It has changed nothing yet: a dash instead of its counts. */
  empty: boolean;
}

export interface ChangesListProps {
  /** The whole task's lines added and removed. */
  whole: {added: number; removed: number};
  /** The work items, in plan order. */
  items: readonly ChangesListItem[];
  /** How many files no work item made; its row shows only when there are some. */
  loose: number;
  picked: ChangesListPick | null;
  onPick: (pick: ChangesListPick) => void;
}

const keyOf = (pick: ChangesListPick) => String(pick);

/**
 * A task's Changes, down the left: Whole task, its work items in plan
 * order, and what no work item made when there is some. One is picked;
 * ↑ and ↓ move through them, the pick following at once.
 */
export function ChangesList({
  whole,
  items,
  loose,
  picked,
  onPick,
}: ChangesListProps) {
  const rows = useRef(new Map<string, HTMLDivElement>());
  const order: ChangesListPick[] = [
    'whole',
    ...items.map(i => i.number),
    ...(loose > 0 ? (['loose'] as const) : []),
  ];
  // The picked row takes the focus in turn, or the first while none is.
  const tabStop = picked !== null && order.includes(picked) ? picked : 'whole';

  const pick = (to: ChangesListPick) => {
    onPick(to);
    rows.current.get(keyOf(to))?.focus();
  };
  const keys = (event: KeyboardEvent) => {
    const at = order.indexOf(picked ?? 'whole');
    const step =
      event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    let to: ChangesListPick | undefined;
    if (step !== 0)
      to = order[Math.min(order.length - 1, Math.max(0, at + step))];
    if (event.key === 'Home') to = order[0];
    if (event.key === 'End') to = order.at(-1);
    if (to === undefined) return;
    event.preventDefault();
    pick(to);
  };
  const row = (value: ChangesListPick, label: string, children: ReactNode) => (
    <div
      key={keyOf(value)}
      ref={element => {
        if (element) rows.current.set(keyOf(value), element);
        else rows.current.delete(keyOf(value));
      }}
      role="option"
      aria-label={label}
      aria-selected={picked === value}
      tabIndex={tabStop === value ? 0 : -1}
      onClick={() => pick(value)}
      className="group flex h-36 shrink-0 cursor-default items-center gap-10 pr-12 pl-16 outline-none transition-colors duration-120 hover:bg-hover focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-accent-ink aria-selected:bg-hover"
    >
      {children}
    </div>
  );

  return (
    <div
      role="listbox"
      aria-label="Changes"
      aria-orientation="vertical"
      onKeyDown={keys}
      className="flex flex-col"
    >
      {row(
        'whole',
        'Whole task',
        <>
          <span className="flex h-16 w-22 shrink-0 items-center justify-center">
            <Icon
              icon={GitCompare}
              className="text-muted group-aria-selected:text-fg"
            />
          </span>
          <span className="flex-1 truncate text-body font-semibold text-fg-soft group-aria-selected:text-fg">
            Whole task
          </span>
          <PlusMinus
            added={whole.added}
            removed={whole.removed}
            className="w-100 justify-end"
          />
        </>,
      )}
      <div aria-hidden className="mb-6 h-1 shrink-0 bg-line" />
      {items.map(item =>
        row(
          item.number,
          `W${item.number} ${item.title}`,
          <>
            <span className="w-22 shrink-0 font-mono text-small text-faint">
              W{item.number}
            </span>
            <span className="min-w-0 flex-1 truncate text-body text-fg-soft group-aria-selected:text-fg">
              {item.title}
            </span>
            {item.working && (
              <Icon
                icon={LoaderCircle}
                size={12}
                label="working"
                className="animate-spin-slow text-working transition-opacity duration-180 starting:opacity-0"
              />
            )}
            {item.column && (
              <span title={item.column.name} className="flex">
                <ColumnMark color={item.column.color} decorative />
              </span>
            )}
            {item.empty ? (
              <span className="w-84 shrink-0 text-right font-mono text-caption text-faint">
                —
              </span>
            ) : (
              <PlusMinus
                added={item.added}
                removed={item.removed}
                className="w-84 justify-end"
              />
            )}
          </>,
        ),
      )}
      {loose > 0 && (
        <>
          <div aria-hidden className="mt-6 mb-6 h-1 shrink-0 bg-line" />
          {row(
            'loose',
            'Not from a work item',
            <>
              <span className="flex h-16 w-22 shrink-0 items-center justify-center">
                <Icon icon={CircleDashed} className="text-faint" />
              </span>
              <span className="min-w-0 flex-1 truncate text-body text-muted group-aria-selected:text-fg">
                Not from a work item
              </span>
              <span className="shrink-0 text-small text-faint">
                {loose} {loose === 1 ? 'file' : 'files'}
              </span>
            </>,
          )}
        </>
      )}
    </div>
  );
}
