import {Button} from '@ui-sdk/react/button';
import {GitCompare, LoaderCircle} from 'lucide-react';
import {type KeyboardEvent, type ReactNode, useRef} from 'react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';
import {type ColumnColor, ColumnMark} from '../marks/ColumnMark';
import {PlusMinus} from './DiffMarks';

/** A row of the list: all the task's changes, or a work item's, by number. */
export type ChangesListPick = 'whole' | number;

/** A file a work item changed, and how many lines of its own are in it. */
export interface ChangesListFile {
  path: string;
  added: number;
  removed: number;
}

export interface ChangesListItem {
  number: number;
  title: string;
  /** What its changes are tinted with. */
  color: ColumnColor;
  /** It is being done now. */
  working: boolean;
  /** The files with changes of its own; none shows a dash. */
  files: readonly ChangesListFile[];
}

export interface ChangesListProps {
  /** All the task's lines added and removed. */
  whole: {added: number; removed: number};
  /** The work items, in the order they are done. */
  items: readonly ChangesListItem[];
  picked: ChangesListPick | null;
  onPick: (pick: ChangesListPick) => void;
  /** A work item's file was pressed: picks the work item, at that file. */
  onPickFile: (number: number, path: string) => void;
}

/** A path's last name, and the folders before it. */
function split(path: string): {folder: string; name: string} {
  const at = path.lastIndexOf('/') + 1;
  return {folder: path.slice(0, at), name: path.slice(at)};
}

const ROW =
  'group flex w-full shrink-0 cursor-default items-center gap-10 pr-12 pl-16 text-left outline-none transition-colors duration-120 hover:bg-hover focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-accent-ink aria-[current=true]:bg-hover';

/** The rows' counts are one column, so the numbers line up. */
const COUNTS = 'min-w-74 justify-end';

const sum = (counts: readonly number[]) => counts.reduce((a, b) => a + b, 0);

/**
 * A task's Changes, down the left: All changes, then its work items, each
 * with its colour and the files it changed under it,
 * and its own lines added and removed. One is picked; ↑ and ↓
 * move through them, the pick following at once.
 */
export function ChangesList({
  whole,
  items,
  picked,
  onPick,
  onPickFile,
}: ChangesListProps) {
  const rows = useRef(new Map<ChangesListPick, HTMLElement>());
  const order: ChangesListPick[] = ['whole', ...items.map(i => i.number)];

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
    onPick(to);
    rows.current.get(to)?.focus();
  };
  const row = (value: ChangesListPick, label: string, children: ReactNode) => (
    <Button
      ref={element => {
        if (element) rows.current.set(value, element);
        else rows.current.delete(value);
      }}
      aria-label={label}
      title={label}
      aria-current={picked === value ? 'true' : undefined}
      onClick={() => onPick(value)}
      className={cn(ROW, 'h-36')}
    >
      {children}
    </Button>
  );

  return (
    <nav aria-label="Changes" onKeyDown={keys} className="flex flex-col">
      {row(
        'whole',
        'All changes',
        <>
          <span className="flex h-16 w-22 shrink-0 items-center justify-center">
            <Icon
              icon={GitCompare}
              className="text-muted group-aria-[current=true]:text-fg"
            />
          </span>
          <span className="flex-1 truncate text-body font-semibold text-fg-soft group-aria-[current=true]:text-fg">
            All changes
          </span>
          <PlusMinus
            added={whole.added}
            removed={whole.removed}
            className={COUNTS}
          />
        </>,
      )}
      <div aria-hidden className="mb-6 h-1 shrink-0 bg-line" />
      {items.map(item => (
        <div
          key={item.number}
          role="group"
          aria-label={`W${item.number}`}
          className="flex flex-col pb-4"
        >
          {row(
            item.number,
            `W${item.number} ${item.title}`,
            <>
              <span className="flex w-22 shrink-0 justify-center">
                <ColumnMark color={item.color} decorative />
              </span>
              <span className="shrink-0 font-mono text-small text-faint">
                W{item.number}
              </span>
              <span className="min-w-0 flex-1 truncate text-body text-fg-soft group-aria-[current=true]:text-fg">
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
              {item.files.length === 0 ? (
                <span className="shrink-0 font-mono text-caption text-faint">
                  —
                </span>
              ) : (
                <PlusMinus
                  added={sum(item.files.map(f => f.added))}
                  removed={sum(item.files.map(f => f.removed))}
                  className={COUNTS}
                />
              )}
            </>,
          )}
          {item.files.map(({path, added, removed}) => {
            const {folder, name} = split(path);
            return (
              <Button
                key={path}
                aria-label={`${path} in W${item.number}`}
                title={path}
                onClick={() => onPickFile(item.number, path)}
                className={cn(ROW, 'h-24 gap-6 pl-48 font-mono text-small')}
              >
                <span className="shrink-0 text-muted">{name}</span>
                <span className="min-w-0 flex-1 truncate text-faint">
                  {folder}
                </span>
                <PlusMinus added={added} removed={removed} className={COUNTS} />
              </Button>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
