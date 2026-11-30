import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {styleOf} from '../../test-utils';
import {Board, type BoardColumnInfo} from './Board';
import {type BoardColumns, type BoardMove} from './board.primitive';
import {KanbanCard} from './KanbanCard';

const COLUMNS: BoardColumnInfo[] = [
  {id: 'todo', name: 'Todo', color: 'gray', worker: {kind: 'you'}},
  {
    id: 'doing',
    name: 'In progress',
    color: 'amber',
    worker: {kind: 'agent', name: 'Claude Code'},
  },
  {id: 'done', name: 'Done', color: 'green', worker: {kind: 'you'}},
];

const TITLES: Record<string, string> = {
  w1: 'Users table',
  w2: 'Sign-in screen',
  w3: 'Google OAuth client',
};

/** A board that keeps its moves, or refuses them all. */
function Kept({
  onMove,
  keep = true,
  canMove,
  onOpen,
}: {
  onMove: (move: BoardMove, value: BoardColumns) => void;
  keep?: boolean;
  canMove?: (card: string, column: string) => boolean;
  onOpen?: (card: string) => void;
}) {
  const [value, setValue] = useState<BoardColumns>({
    todo: ['w1', 'w2'],
    doing: ['w3'],
    done: [],
  });
  return (
    <Board
      columns={COLUMNS}
      value={value}
      onMove={(next, move) => {
        onMove(move, next);
        if (keep) setValue(next);
      }}
      canMove={canMove}
      cardLabel={card => TITLES[card]}
      renderCard={card => (
        <KanbanCard
          number={Number(card.slice(1))}
          title={TITLES[card] ?? card}
          onOpen={() => onOpen?.(card)}
        />
      )}
    />
  );
}

/** The titles in a column, top to bottom. */
const titlesIn = (column: string) =>
  page
    .getByRole('region', {name: column})
    .getByRole('article')
    .elements()
    .map(card => card.getAttribute('aria-label'));

describe('Board', () => {
  it('shows each column with its head and its cards in order', async () => {
    await render(<Kept onMove={() => {}} />);

    expect(titlesIn('Todo')).toEqual(['W1 Users table', 'W2 Sign-in screen']);
    expect(titlesIn('In progress')).toEqual(['W3 Google OAuth client']);
    await expect
      .element(page.getByRole('heading', {name: 'Todo, 2, Needs you'}))
      .toBeVisible();
    await expect
      .element(page.getByRole('heading', {name: 'Done, 0, Needs you'}))
      .toBeVisible();
  });

  it('lays its columns 262 wide, 10 apart, leaving its padding to its layout', async () => {
    await render(<Kept onMove={() => {}} />);

    const todo = page.getByRole('region', {name: 'Todo'}).element();
    const doing = page.getByRole('region', {name: 'In progress'}).element();
    const box = (el: Element) => el.getBoundingClientRect();
    expect(box(todo).width).toBe(262);
    expect(box(doing).left - box(todo).right).toBe(10);
    expect(styleOf(todo.parentElement!).padding).toBe('0px');
  });

  it('moves a card to the next column with Space and the arrow keys', async () => {
    const onMove = vi.fn<(move: BoardMove, value: BoardColumns) => void>();
    await render(<Kept onMove={onMove} />);

    (
      page.getByRole('button', {name: 'Users table'}).element() as HTMLElement
    ).focus();
    await userEvent.keyboard(' ');
    await userEvent.keyboard('{ArrowRight}');
    await userEvent.keyboard(' ');

    expect(onMove).toHaveBeenCalledOnce();
    expect(onMove.mock.calls[0]?.[0]).toMatchObject({
      key: 'w1',
      from: 'todo',
      to: 'doing',
    });
    expect(titlesIn('Todo')).toEqual(['W2 Sign-in screen']);
    expect(titlesIn('In progress')).toContain('W1 Users table');
  });

  it('skips a column a card can’t go to', async () => {
    const onMove = vi.fn<(move: BoardMove, value: BoardColumns) => void>();
    await render(
      <Kept onMove={onMove} canMove={(_card, column) => column !== 'doing'} />,
    );

    (
      page.getByRole('button', {name: 'Users table'}).element() as HTMLElement
    ).focus();
    await userEvent.keyboard(' ');
    await userEvent.keyboard('{ArrowRight}');
    await userEvent.keyboard(' ');

    expect(onMove.mock.calls[0]?.[0]).toMatchObject({
      key: 'w1',
      from: 'todo',
      to: 'done',
    });
  });

  it('puts a card back when the move isn’t kept', async () => {
    const onMove = vi.fn<(move: BoardMove, value: BoardColumns) => void>();
    await render(<Kept onMove={onMove} keep={false} />);

    (
      page.getByRole('button', {name: 'Users table'}).element() as HTMLElement
    ).focus();
    await userEvent.keyboard(' ');
    await userEvent.keyboard('{ArrowRight}');
    await userEvent.keyboard(' ');

    expect(onMove).toHaveBeenCalledOnce();
    await expect
      .poll(() => titlesIn('Todo'))
      .toEqual(['W1 Users table', 'W2 Sign-in screen']);
  });

  it('moves a card by dragging it', async () => {
    const onMove = vi.fn<(move: BoardMove, value: BoardColumns) => void>();
    await render(<Kept onMove={onMove} />);

    await page
      .getByRole('article', {name: 'W2 Sign-in screen'})
      .dropTo(page.getByRole('list', {name: 'Done cards'}));

    await expect.poll(() => onMove.mock.calls.length).toBe(1);
    expect(onMove.mock.calls[0]?.[0]).toMatchObject({
      key: 'w2',
      from: 'todo',
      to: 'done',
    });
  });

  it('still opens a card from its title, without moving it', async () => {
    const onMove = vi.fn<(move: BoardMove, value: BoardColumns) => void>();
    const onOpen = vi.fn<(card: string) => void>();
    await render(<Kept onMove={onMove} onOpen={onOpen} />);

    await page.getByRole('button', {name: 'Google OAuth client'}).click();

    expect(onOpen).toHaveBeenCalledWith('w3');
    expect(onMove).not.toHaveBeenCalled();
  });
});
