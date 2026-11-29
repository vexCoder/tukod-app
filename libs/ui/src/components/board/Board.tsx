'use client';

import {createParts} from '@ui-sdk/react/primitive';
import {motion} from 'motion/react';
import type {ReactNode} from 'react';
import {cn} from '../../utils/cn';
import {DURATION, EASE_OUT} from '../../utils/motion';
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
  worker: {kind: 'you'} | {kind: 'agent'; name: string};
}

export interface BoardProps {
  /** The columns, left to right. */
  columns: readonly BoardColumnInfo[];
  /** Each column's cards, in order, by key. */
  value: BoardColumns;
  /** A card was dropped. Keep the move in `value`, or leave `value` to undo it. */
  onMove: (value: BoardColumns, move: BoardMove) => void;
  /** Whether a card can move into a column, like along a transition. */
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

/**
 * The board: columns of cards that move by drag, or by Space and the arrow
 * keys on a focused card, only into a column a card may go.
 */
export function Board({
  columns,
  value,
  onMove,
  canMove,
  cardLabel,
  renderCard,
  footer,
  empty,
  className,
}: BoardProps) {
  const nameOf = (id: string) => columns.find(c => c.id === id)?.name;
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
      order={columns.map(c => c.id)}
      cardLabel={cardLabel}
      columnLabel={nameOf}
      className={cn('flex min-h-full items-start gap-12 p-16', className)}
    >
      {({columns: lists}) =>
        columns.map(column => {
          const cards = lists[column.id] ?? [];
          return (
            <section
              key={column.id}
              aria-label={column.name}
              className="flex w-262 shrink-0 flex-col gap-8"
            >
              <ColumnHead
                name={column.name}
                color={column.color}
                count={cards.length}
                worker={column.worker}
              />
              <BoardList
                value={column.id}
                aria-label={`${column.name} cards`}
                className="flex min-h-64 flex-col gap-8"
              >
                {cards.map(card => (
                  <BoardCard
                    key={card}
                    value={card}
                    // Cards glide to where they land, slow, as an agent moves them.
                    render={
                      <motion.li
                        layout="position"
                        layoutId={`board-card-${card}`}
                        transition={{
                          layout: {duration: DURATION.slow, ease: EASE_OUT},
                        }}
                      />
                    }
                    className={cn(
                      'relative touch-none select-none',
                      // Moved by keys: it stays in view, outlined, holding focus.
                      'data-moving:outline-1 data-moving:outline-offset-2 data-moving:outline-accent',
                      // Dragged: where it lands is a dashed slot under the copy.
                      'data-dragging:border data-dragging:border-dashed data-dragging:border-dash data-dragging:outline-none data-dragging:*:invisible',
                      'data-drag-preview:-translate-y-1 data-drag-preview:-rotate-4 data-drag-preview:shadow-dialog',
                    )}
                  >
                    {renderCard(card)}
                  </BoardCard>
                ))}
              </BoardList>
              {cards.length === 0 && empty?.(column.id)}
              {footer?.(column.id)}
            </section>
          );
        })
      }
    </BoardRoot>
  );
}
