import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {sameColor, styleOf} from '../../test-utils';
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
  locked,
  onOpen,
  onPickUp,
  onPutDown,
  refused,
}: {
  onMove: (move: BoardMove, value: BoardColumns) => void;
  keep?: boolean;
  locked?: boolean;
  canMove?: (card: string, column: string) => boolean;
  onOpen?: (card: string) => void;
  onPickUp?: (card: string, from: string) => void;
  onPutDown?: (card: string) => void;
  refused?: Record<string, string>;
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
      locked={locked}
      onPickUp={onPickUp}
      onPutDown={onPutDown}
      refused={refused}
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

/** What screen readers have been told, from UI SDK's live regions. */
const heard = () =>
  [...document.querySelectorAll('[data-ui-sdk-announcer]')]
    .map(region => region.textContent)
    .join(' ');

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

  it('tells screen readers a dropped card is moving, not that it moved, as the move can still be refused', async () => {
    await render(<Kept onMove={() => {}} keep={false} />);
    (
      page.getByRole('button', {name: 'Users table'}).element() as HTMLElement
    ).focus();

    await userEvent.keyboard(' ');
    await userEvent.keyboard('{ArrowRight}');
    await userEvent.keyboard(' ');

    await expect.poll(heard).toContain('Moving Users table to In progress.');
    expect(heard()).not.toContain('Dropped');
  });

  it('tells screen readers a card put back where it was is dropped there', async () => {
    await render(<Kept onMove={() => {}} />);
    (
      page.getByRole('button', {name: 'Users table'}).element() as HTMLElement
    ).focus();

    await userEvent.keyboard(' ');
    await userEvent.keyboard(' ');

    await expect
      .poll(heard)
      .toContain('Dropped Users table in Todo, position 1 of 2.');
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

  it('says when a card is picked up, from where, and when it is put down', async () => {
    const onPickUp = vi.fn<(card: string, from: string) => void>();
    const onPutDown = vi.fn<(card: string) => void>();
    await render(
      <Kept onMove={() => {}} onPickUp={onPickUp} onPutDown={onPutDown} />,
    );

    (
      page.getByRole('button', {name: 'Users table'}).element() as HTMLElement
    ).focus();
    await userEvent.keyboard(' ');
    await expect.poll(() => onPickUp.mock.calls).toEqual([['w1', 'todo']]);
    expect(onPutDown).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');

    await expect.poll(() => onPutDown.mock.calls).toEqual([['w1']]);
    expect(onPickUp).toHaveBeenCalledOnce();
  });

  it('dims a column that won’t take the card up, saying why under its cards, and only while it is up', async () => {
    const refused = {
      todo: 'Won’t take W1: it is where W1 is',
      done: 'Won’t take W1: 3 at a time',
    };
    await render(<Kept onMove={() => {}} refused={refused} />);
    const done = page.getByRole('region', {name: 'Done'});
    const todo = page.getByRole('region', {name: 'Todo'});
    const opacity = (list: string) =>
      styleOf(page.getByRole('list', {name: list}).element()).opacity;

    expect(done.element().textContent).not.toContain('3 at a time');
    (
      page.getByRole('button', {name: 'Users table'}).element() as HTMLElement
    ).focus();
    await userEvent.keyboard(' ');

    await expect
      .element(done.getByText('Won’t take W1: 3 at a time'))
      .toBeVisible();
    await expect.poll(() => opacity('Done cards')).toBe('0.4');
    const chip = done.getByText('Won’t take W1: 3 at a time').element();
    expect(styleOf(chip).opacity).toBe('1');
    expect(sameColor(styleOf(chip).borderTopColor, '#e5534b66')).toBe(true);
    // The column it is from, and one with nothing against it, stay as they are.
    expect(todo.element().textContent).not.toContain('it is where W1 is');
    expect(opacity('Todo cards')).toBe('1');
    expect(opacity('In progress cards')).toBe('1');
    await userEvent.keyboard('{Escape}');

    await expect
      .element(done.getByText('Won’t take W1: 3 at a time'))
      .not.toBeInTheDocument();
    await expect.poll(() => opacity('Done cards')).toBe('1');
  });

  it('still hands over a drop on a column that won’t take it, for the real answer', async () => {
    const onMove = vi.fn<(move: BoardMove, value: BoardColumns) => void>();
    await render(
      <Kept onMove={onMove} refused={{doing: 'Won’t take W1: 3 at a time'}} />,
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
      to: 'doing',
    });
  });

  it('moves nothing while locked, by dragging or by keys, and still opens a card', async () => {
    const onMove = vi.fn<(move: BoardMove, value: BoardColumns) => void>();
    const onOpen = vi.fn<(card: string) => void>();
    await render(<Kept onMove={onMove} locked onOpen={onOpen} />);

    await page
      .getByRole('article', {name: 'W2 Sign-in screen'})
      .dropTo(page.getByRole('list', {name: 'Done cards'}));
    const users = page.getByRole('button', {name: 'Users table'});
    (users.element() as HTMLElement).focus();
    await userEvent.keyboard(' ');
    await userEvent.keyboard('{ArrowRight}');
    await userEvent.keyboard(' ');
    await users.click();

    expect(onMove).not.toHaveBeenCalled();
    expect(titlesIn('Todo')).toEqual(['W1 Users table', 'W2 Sign-in screen']);
    expect(titlesIn('Done')).toEqual([]);
    expect(onOpen).toHaveBeenCalledWith('w1');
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

/** The lowest opacity the element is seen at over the next `ms`, frame by frame. */
function lowestOpacity(find: () => Element, ms = 400): Promise<number> {
  return new Promise(resolve => {
    let lowest = Number.POSITIVE_INFINITY;
    const end = performance.now() + ms;
    const look = () => {
      lowest = Math.min(lowest, Number(getComputedStyle(find()).opacity));
      if (performance.now() < end) requestAnimationFrame(look);
      else resolve(lowest);
    };
    look();
  });
}

describe('Board’s lanes', () => {
  it('runs each column the board’s full height, padded 8 round and 10 under, on a faint lane fading down', async () => {
    await render(
      <div style={{height: 400}}>
        <Kept onMove={() => {}} />
      </div>,
    );

    const todo = page.getByRole('region', {name: 'Todo'}).element();
    const done = page.getByRole('region', {name: 'Done'}).element();
    expect(todo.getBoundingClientRect().height).toBe(400);
    expect(done.getBoundingClientRect().height).toBe(400);
    const style = styleOf(todo);
    expect([
      style.paddingTop,
      style.paddingRight,
      style.paddingBottom,
      style.paddingLeft,
    ]).toEqual(['8px', '8px', '10px', '8px']);
    // White at 6/255 at its head, 3/255 at 60% down, then nothing.
    const lane = style.backgroundImage;
    expect(lane.startsWith('linear-gradient(')).toBe(true);
    const stops = lane.match(/rgba?\([^)]*\)( \d+%)?/g) ?? [];
    expect(stops).toHaveLength(3);
    expect(sameColor(stops[0]!, '#ffffff06')).toBe(true);
    expect(sameColor(stops[1]!, '#ffffff03')).toBe(true);
    expect(stops[1]!.endsWith(' 60%')).toBe(true);
    expect(sameColor(stops[2]!, '#00000000')).toBe(true);
  });
});

describe('Board’s cards coming and going', () => {
  /** A board whose Todo gets W4 from a button, as a work item is added. */
  function Growing() {
    const [value, setValue] = useState<BoardColumns>({
      todo: ['w1', 'w2'],
      doing: ['w3'],
      done: [],
    });
    return (
      <>
        <button
          type="button"
          onClick={() =>
            setValue(was => ({...was, todo: [...(was.todo ?? []), 'w4']}))
          }
        >
          Add W4
        </button>
        <Board
          columns={COLUMNS}
          value={value}
          onMove={setValue}
          cardLabel={card => TITLES[card] ?? 'Store tokens'}
          renderCard={card => (
            <KanbanCard
              number={Number(card.slice(1))}
              title={TITLES[card] ?? 'Store tokens'}
            />
          )}
        />
      </>
    );
  }
  const card = (name: string) => () =>
    page.getByRole('article', {name}).element().closest('li')!;

  it('shows the cards there at first in place, without fading them in', async () => {
    await render(<Growing />);

    expect(await lowestOpacity(card('W1 Users table'))).toBe(1);
  });

  it('slides a card in as it is added', async () => {
    await render(<Growing />);

    await page.getByRole('button', {name: 'Add W4'}).click();

    expect(await lowestOpacity(card('W4 Store tokens'))).toBeLessThan(1);
    await expect
      .poll(() => styleOf(card('W4 Store tokens')()).opacity)
      .toBe('1');
    expect(titlesIn('Todo')).toEqual([
      'W1 Users table',
      'W2 Sign-in screen',
      'W4 Store tokens',
    ]);
  });
});
