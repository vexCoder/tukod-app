import type {TransferMessage} from '@ui-sdk/core';
import {describe, expect, it} from 'vite-plus/test';
import {boardMessage} from './board.primitive';

const COLUMNS = {todo: ['w1', 'w2'], doing: ['w3'], done: []};
const LABELS: Record<string, string> = {
  todo: 'Todo',
  doing: 'In progress',
  done: 'Done',
};
const label = (column: string) => LABELS[column] ?? column;

/** What UI SDK says of W1 at a step, in the column named `list`. */
function step(
  type: TransferMessage['type'],
  list: string,
  position = 1,
  total = 2,
): TransferMessage {
  return {type, key: 'w1', label: 'Users table', list, position, total};
}

describe('boardMessage', () => {
  it('says a card dropped into another column is moving, since the move can still be refused', () => {
    expect(boardMessage(step('drop', 'In progress'), COLUMNS, label)).toBe(
      'Moving Users table to In progress.',
    );
  });

  it('says a card dropped back in its own column is dropped there', () => {
    expect(boardMessage(step('drop', 'Todo'), COLUMNS, label)).toBe(
      'Dropped Users table in Todo, position 1 of 2.',
    );
  });

  it('keeps UI SDK’s words for picking up, moving and putting back', () => {
    expect(boardMessage(step('grab', 'Todo'), COLUMNS, label)).toBe(
      'Picked up Users table, Todo, position 1 of 2.',
    );
    expect(boardMessage(step('move', 'In progress', 2), COLUMNS, label)).toBe(
      'Users table, In progress, position 2 of 2.',
    );
    expect(boardMessage(step('cancel', 'Todo'), COLUMNS, label)).toBe(
      'Moved Users table back to Todo, position 1 of 2.',
    );
  });

  it('says dropped when it can’t tell where the card came from', () => {
    expect(
      boardMessage(step('drop', 'In progress'), {doing: ['w3']}, label),
    ).toBe('Dropped Users table in In progress, position 1 of 2.');
  });
});
