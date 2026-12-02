'use client';

import {createParts} from '@ui-sdk/react/primitive';
import {Ban} from 'lucide-react';
import {motion} from 'motion/react';
import {
  type KeyboardEvent,
  type ReactNode,
  type SyntheticEvent,
  useEffect,
  useRef,
} from 'react';
import {cn} from '../../utils/cn';
import {DURATION, EASE_OUT, GLIDE} from '../../utils/motion';
import {Icon} from '../base/Icon';
import type {ColumnColor} from '../marks/ColumnMark';
import {
  board,
  type BoardChangeDetails,
  type BoardColumns,
  type BoardMove,
} from './board.primitive';
import {ColumnHead} from './ColumnHead';

const {
  Root: BoardRoot,
  Column: BoardList,
  Card: BoardCard,
} = createParts(board, {root: 'div', column: 'ul', card: 'li'});

export {BoardCard, BoardList, BoardRoot};

export interface BoardColumnInfo {
  id: string;
  name: string;
  color: ColumnColor;
  /** Who works its items, when the board knows: you, or an agent, named. */
  worker?: {kind: 'you'} | {kind: 'agent'; name: string};
}

export interface BoardProps {
  /** The columns, left to right. */
  columns: readonly BoardColumnInfo[];
  /** Each column's cards, in order, by key. */
  value: BoardColumns;
  /** A card was dropped. Keep the move in `value`, or leave `value` to undo it. */
  onMove: (value: BoardColumns, move: BoardMove) => void;
  /** A card was picked up, by pointer or by Space, from the column it is in. */
  onPickUp?: (card: string, from: string) => void;
  /** The card picked up was dropped or put back. */
  onPutDown?: (card: string) => void;
  /**
   * While a card is up, the columns that won't take it, each with why, like
   * `Won't take W4: 3 at a time`. They dim, and say so under their cards.
   * A drop there still goes to `onMove`, where the real answer is.
   */
  refused?: Readonly<Record<string, string>>;
  /**
   * Nothing on it moves: no card is picked up, by pointer or by Space, as on
   * a cancelled task's board. Its cards still open.
   */
  locked?: boolean;
  /** Whether a card can move into a column. Every column takes it without. */
  canMove?: (card: string, column: string) => boolean;
  /** A card's name, read out as it moves. */
  cardLabel?: (card: string) => string | undefined;
  /** Draws a card, like a KanbanCard. */
  renderCard: (card: string) => ReactNode;
  /** Under a column's cards, like Add work item. */
  footer?: (column: string) => ReactNode;
  /** In a column with no cards. */
  empty?: (column: string) => ReactNode;
  className?: string;
}

// A column's lane, faint at its head and fading out down it.
const LANE =
  'bg-[linear-gradient(to_bottom,#ffffff06,#ffffff03_60%,transparent)]';

/** Tells of a card picked up and put down, as the board's draft changes. */
function Moving({
  card,
  from,
  onPickUp,
  onPutDown,
}: {
  card: string | null;
  from: string | null;
  onPickUp?: (card: string, from: string) => void;
  onPutDown?: (card: string) => void;
}) {
  const up = useRef<string | null>(null);
  useEffect(() => {
    if (card === up.current) return;
    if (up.current !== null) onPutDown?.(up.current);
    up.current = card;
    if (card !== null && from !== null) onPickUp?.(card, from);
  });
  return null;
}

/**
 * The board: columns of cards that move by drag, or by Space and the arrow
 * keys on a focused card, into any column that takes them. Each column runs
 * its full height. While a card is up, a column that would refuse it dims
 * and says why under its cards. A card added slides in; one moved glides to
 * where it lands; those there at first show in place.
 */
export function Board({
  columns,
  value,
  onMove,
  onPickUp,
  onPutDown,
  refused = {},
  canMove,
  locked,
  cardLabel,
  renderCard,
  footer,
  empty,
  className,
}: BoardProps) {
  const nameOf = (id: string) => columns.find(c => c.id === id)?.name;
  // The cards shown before this render, to tell one added from one moved.
  // None yet on first show, when nothing slides in.
  const shown = useRef<ReadonlySet<string> | null>(null);
  const before = shown.current;
  useEffect(() => {
    shown.current = new Set(Object.values(value).flat());
  });
  return (
    <BoardRoot
      aria-label="Board"
      value={value}
      onValueChange={(next: BoardColumns, details: BoardChangeDetails) =>
        onMove(next, {
          key: details.key,
          from: details.from,
          to: details.to,
          index: details.index,
        })
      }
      canMove={canMove}
      // Locked, a press or Space never reaches a card to pick it up.
      {...(locked && {
        onPointerDownCapture: (event: SyntheticEvent) =>
          event.stopPropagation(),
        onKeyDownCapture: (event: KeyboardEvent) => {
          if (event.key === ' ') event.stopPropagation();
        },
      })}
      order={columns.map(c => c.id)}
      cardLabel={cardLabel}
      columnLabel={nameOf}
      className={cn('flex min-h-full gap-10', className)}
    >
      {({columns: lists, moving}) => [
        <Moving
          key="moving"
          card={moving?.key ?? null}
          from={moving?.from ?? null}
          onPickUp={onPickUp}
          onPutDown={onPutDown}
        />,
        ...columns.map(column => {
          const cards = lists[column.id] ?? [];
          // Only while a card from another column is up.
          const refusal =
            moving !== null && moving.from !== column.id
              ? (refused[column.id] ?? null)
              : null;
          const dim = cn(
            'transition-opacity duration-120',
            refusal !== null && 'opacity-40',
          );
          return (
            <section
              key={column.id}
              aria-label={column.name}
              data-refuses={refusal === null ? undefined : ''}
              className={cn(
                'flex w-262 shrink-0 flex-col gap-8 px-8 pt-8 pb-10',
                LANE,
              )}
            >
              <ColumnHead
                name={column.name}
                color={column.color}
                count={cards.length}
                worker={column.worker}
                className={dim}
              />
              <BoardList
                value={column.id}
                aria-label={`${column.name} cards`}
                className={cn('flex min-h-64 flex-col gap-8', dim)}
              >
                {cards.map(card => (
                  <BoardCard
                    key={card}
                    value={card}
                    // Cards glide to where they land, slow, as an agent moves
                    // them; one added slides in (React Bits' Animated List).
                    render={
                      <motion.li
                        layout="position"
                        layoutId={`board-card-${card}`}
                        initial={
                          before !== null && !before.has(card)
                            ? {opacity: 0, y: 8}
                            : false
                        }
                        animate={{opacity: 1, y: 0}}
                        transition={{
                          ...GLIDE,
                          layout: {duration: DURATION.slow, ease: EASE_OUT},
                        }}
                      />
                    }
                    className={cn(
                      'relative touch-none select-none',
                      // Moved by keys: it stays in view, outlined, holding focus.
                      'data-moving:outline-1 data-moving:outline-offset-2 data-moving:outline-accent',
                      // Dragged: the card shows faint where it lands, under the copy.
                      'data-dragging:opacity-30 data-dragging:outline-none',
                      // The copy: narrower, tipped and lifted.
                      'data-drag-preview:w-236 data-drag-preview:-rotate-3 data-drag-preview:opacity-100 data-drag-preview:shadow-[0_14px_28px_#000000cc]',
                    )}
                  >
                    {renderCard(card)}
                  </BoardCard>
                ))}
              </BoardList>
              {refusal !== null && (
                // Where a drop would land: why it wouldn't stay.
                <p
                  data-refusal
                  className="flex items-start gap-6 border border-failed/40 bg-raised px-10 py-6 text-small text-fg-soft transition-opacity duration-120 starting:opacity-0"
                >
                  <Icon icon={Ban} size={12} className="mt-2 text-failed" />
                  {refusal}
                </p>
              )}
              {cards.length === 0 && empty?.(column.id)}
              {footer?.(column.id)}
            </section>
          );
        }),
      ]}
    </BoardRoot>
  );
}
