// The board's behaviour: cards move between columns by drag or keyboard,
// into any column that takes them. UI SDK's transfer does the moving, the
// dragged copy, the announcements and the edge scrolling.
import {
  type ChangeDetails,
  createChange,
  createTransfer,
  definePrimitive,
  type TransferDraft,
  type TransferLists,
  type TransferMessage,
  type TransferReason,
  transferMessage,
} from '@ui-sdk/core';

/** Each column's cards, in order, by key. */
export type BoardColumns = TransferLists;

/** A card that moved: which one, from which column to which, and where in it. */
export interface BoardMove {
  key: string;
  from: string;
  to: string;
  index: number;
}

export type BoardChangeDetails = ChangeDetails<TransferReason> & BoardMove;

export interface BoardOptions {
  value?: BoardColumns;
  defaultValue?: BoardColumns;
  /** A card moved. With `value`, keep the move or leave `value` to undo it. */
  onValueChange?: (value: BoardColumns, details: BoardChangeDetails) => void;
  /** Whether a card can move into a column. Every column takes it without. */
  canMove?: (card: string, column: string) => boolean;
  /** The columns from left to right, for the keyboard. */
  order?: string[];
  /** A card's name, read out as it moves. */
  cardLabel?: (card: string) => string | undefined;
  /** A column's name, read out as a card moves into it. */
  columnLabel?: (column: string) => string | undefined;
}

/**
 * What screen readers hear at each step: UI SDK's words, except for a drop
 * into another column. That only asks for the move, which can still be
 * refused, so it says the card is moving rather than that it moved.
 * `columns` are the columns as they were before the drop.
 */
export function boardMessage(
  message: TransferMessage,
  columns: BoardColumns,
  columnLabel: (column: string) => string = column => column,
): string {
  if (message.type !== 'drop') return transferMessage(message);
  const from = Object.keys(columns).find(column =>
    columns[column]?.includes(message.key),
  );
  if (from === undefined || columnLabel(from) === message.list) {
    return transferMessage(message);
  }
  return `Moving ${message.label} to ${message.list}.`;
}

export const board = definePrimitive({
  name: 'board',
  options: {
    value: 'value',
    defaultValue: 'value',
    onValueChange: 'callback',
    canMove: 'callback',
    order: 'list',
    cardLabel: 'callback',
    columnLabel: 'callback',
  },
  controlled: ['value'],
  state: (options: BoardOptions) => ({
    value: options.value ?? options.defaultValue ?? {},
    moving: null as TransferDraft | null,
  }),
  sync: options => (options.value === undefined ? {} : {value: options.value}),
  api: context => {
    const change = createChange(context);
    const transfer = createTransfer(context, {
      key: 'value',
      draft: 'moving',
      set: (value, {reason, event, key, from, to, index}) =>
        change('value', value, {reason, event, key, from, to, index}),
      order: () =>
        context.options().order ?? Object.keys(context.store.get().value),
      accepts: (card, column) =>
        context.options().canMove?.(card, column) ?? true,
      label: card => context.options().cardLabel?.(card),
      listLabel: column => context.options().columnLabel?.(column),
      message: message =>
        boardMessage(
          message,
          context.store.get().value,
          column => context.options().columnLabel?.(column) ?? column,
        ),
    });
    return {transfer};
  },
  slots: slot => ({
    root: slot<
      object,
      {columns: BoardColumns; moving: {key: string; from: string} | null}
    >({
      state: (state, part) => ({
        columns: part.api.transfer.lists(state),
        // The card picked up, by pointer or by keys, and the column it left.
        moving: state.moving
          ? {key: state.moving.key, from: state.moving.from}
          : null,
      }),
      attrs: () => ({'aria-roledescription': 'board'}),
    }),
    column: slot<{value: string}>({
      props: {value: 'string'},
      bind: (el, part) => part.api.transfer.bindList(el, part.key),
    }),
    card: slot<{value: string}, {moving: boolean; dragging: boolean}>({
      props: {value: 'string'},
      state: (state, part) => ({
        moving: part.api.transfer.moving(state, part.key),
        dragging: part.api.transfer.dragging(state, part.key),
      }),
      attrs: (state, part) => ({
        // Focus comes back here when the card lands in another column.
        tabindex: '-1',
        'data-moving': part.api.transfer.moving(state, part.key)
          ? ''
          : undefined,
        'data-dragging': part.api.transfer.dragging(state, part.key)
          ? ''
          : undefined,
      }),
      on: {
        // Keys reach it from the card's own button, which would take Space too.
        keydown: (event, {api, key}) => {
          if (api.transfer.keydown(event, key)) event.preventDefault();
        },
        pointerdown: (event, {api, key}) => {
          api.transfer.pointerdown(event, key);
        },
      },
      bind: (el, part) => part.api.transfer.bindItem(el, part.key),
    }),
  }),
});
