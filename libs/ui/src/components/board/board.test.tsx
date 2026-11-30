import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {Board, type BoardColumnInfo} from './Board';
import type {BoardColumns, BoardMove} from './board.primitive';
import {ColumnHead} from './ColumnHead';
import {KanbanCard} from './KanbanCard';
import {AddCard, NewCard, type NewCardValue} from './NewCard';

const CONTROL = '#1a1b1e';
const DASH = '#3a3b40';

describe('KanbanCard', () => {
  it('keeps inside its column while it glows, however long its words', async () => {
    await render(
      <div className="w-240">
        <KanbanCard
          number={3}
          title="Sign in with Google"
          description={'GoogleOAuthCallbackHandlerThatIsFarTooLongToFit'.repeat(
            3,
          )}
          state="working"
        />
      </div>,
    );

    const column = document.querySelector('.w-240')!.getBoundingClientRect();
    const card = document.querySelector('[data-glow]')!.getBoundingClientRect();
    expect(card.width).toBeLessThanOrEqual(column.width);
    await expect.element(page.getByText('W3')).toBeVisible();
    const number = page.getByText('W3').element().getBoundingClientRect();
    expect(number.right).toBeLessThanOrEqual(column.right);
  });

  it('opens its work item from its title, with its number, counts, line and tags', async () => {
    const onOpen = vi.fn<() => void>();
    await render(
      <KanbanCard
        number={3}
        title="Google OAuth client"
        description="Consent URL, token swap and refresh"
        tests={{passed: 2, total: 4}}
        diff={{added: 48, removed: 1}}
        event={<span>Ran pnpm test</span>}
        tags={['api', 'auth']}
        onOpen={onOpen}
      />,
    );
    const card = page.getByRole('article', {name: 'W3 Google OAuth client'});

    await card.getByRole('button', {name: 'Google OAuth client'}).click();

    expect(onOpen).toHaveBeenCalledOnce();
    await expect
      .element(card.getByLabelText('2 of 4 tests passed'))
      .toHaveTextContent('2/4');
    await expect
      .element(card.getByLabelText('48 lines added, 1 removed'))
      .toHaveTextContent('+48−1');
    await expect.element(card.getByText('Ran pnpm test')).toBeVisible();
    expect(
      card
        .getByRole('list', {name: 'Tags'})
        .getByRole('listitem')
        .elements()
        .map(t => t.textContent),
    ).toEqual(['api', 'auth']);
  });

  it('has a quiet border, lighter while hovered', async () => {
    await render(<KanbanCard number={6} title="Store refresh tokens" />);
    const card = page.getByRole('article');

    expect(styleOf(card.element()).borderTopColor).toBe(rgb(CONTROL));
    await card.hover();

    await expect
      .poll(() => styleOf(card.element()).borderTopColor)
      .toBe(rgb(DASH));
  });

  it('glows amber round its border while its agent works, red and still once it failed', async () => {
    await render(
      <div>
        <KanbanCard number={3} title="Working" state="working" />
        <KanbanCard number={1} title="Failed" state="failed" />
      </div>,
    );

    const glowOf = (name: string) =>
      page
        .getByRole('article', {name})
        .element()
        .querySelector('[data-glow]') as Element;
    const border = (el: Element) =>
      styleOf(el.firstElementChild as Element).backgroundImage;
    expect(styleOf(glowOf('W3 Working')).animationName).toBe('glow-spin');
    expect(border(glowOf('W3 Working'))).toContain('rgb(228, 182, 75)');
    expect(styleOf(glowOf('W1 Failed')).animationName).toBe('none');
    expect(border(glowOf('W1 Failed'))).toContain('rgb(229, 83, 75)');
  });
});

describe('ColumnHead', () => {
  it('names the column, how many it holds, and who works it', async () => {
    await render(
      <div>
        <ColumnHead name="Todo" color="gray" count={2} worker={{kind: 'you'}} />
        <ColumnHead
          name="In progress"
          color="amber"
          count={1}
          worker={{kind: 'agent', name: 'Claude Code'}}
        />
      </div>,
    );

    await expect
      .element(page.getByRole('heading', {name: 'Todo, 2, Needs you'}))
      .toBeVisible();
    await expect
      .element(
        page.getByRole('heading', {
          name: 'In progress, 1, Claude Code works it',
        }),
      )
      .toBeVisible();
  });
});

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

describe('AddCard and NewCard', () => {
  it('adds a work item with its title, line, milestone and tags', async () => {
    const onAdd = vi.fn<(card: NewCardValue) => void>();
    await render(
      <NewCard
        number={7}
        milestones={[{id: 'm1', label: 'Sessions survive a restart'}]}
        tags={[
          {id: 't1', label: 'auth'},
          {id: 't2', label: 'db'},
        ]}
        onAdd={onAdd}
        onCancel={() => {}}
      />,
    );
    const add = page.getByRole('button', {name: 'Add'});

    await expect.element(page.getByText('Becomes W7')).toBeVisible();
    await expect.element(add).toBeDisabled();
    await page
      .getByRole('textbox', {name: 'Title'})
      .fill(' Sign-out clears the keychain ');
    await page.getByRole('textbox', {name: 'Description'}).fill('One line');
    await page.getByRole('button', {name: 'Milestone: none'}).click();
    await page
      .getByRole('menuitemradio', {name: 'Sessions survive a restart'})
      .click();
    await page.getByRole('button', {name: 'Add a tag'}).click();
    await page.getByRole('option', {name: 'auth'}).click();
    await userEvent.keyboard('{Escape}');
    await page.getByRole('textbox', {name: 'Title'}).click();
    await userEvent.keyboard('{Enter}');

    expect(onAdd).toHaveBeenCalledWith({
      title: 'Sign-out clears the keychain',
      description: 'One line',
      milestoneId: 'm1',
      tagIds: ['t1'],
    });
  });

  it('gives up with Cancel or Esc', async () => {
    const onCancel = vi.fn<() => void>();
    await render(
      <NewCard
        number={7}
        milestones={[]}
        tags={[]}
        onAdd={() => {}}
        onCancel={onCancel}
      />,
    );

    await userEvent.keyboard('{Escape}');
    await page.getByRole('button', {name: 'Cancel'}).click();

    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it('opens a new card from its column', async () => {
    const onClick = vi.fn<() => void>();
    await render(<AddCard onClick={onClick} />);

    await page.getByRole('button', {name: 'Add work item'}).click();

    expect(onClick).toHaveBeenCalledOnce();
  });
});
