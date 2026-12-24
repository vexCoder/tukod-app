import {ListChecks, RotateCcw} from 'lucide-react';
import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {ListRow, RowAction, RowMeta} from './ListRow';

const DONE = '#4cb782';
const MUTED = '#8a8b91';

const HOVER = '#ffffff0f';

describe('ListRow', () => {
  it('opens from anywhere on it, named by its title', async () => {
    const onOpen = vi.fn<() => void>();
    await render(
      <ListRow
        id="TUK-12"
        title="Google auth"
        line={<span>Check failed</span>}
        meta={<RowMeta label="work items">1/6</RowMeta>}
        onOpen={onOpen}
      />,
    );

    const title = page.getByRole('button', {name: 'Google auth'});
    const row = page.elementLocator(title.element().parentElement as Element);
    const {width} = (row.element() as HTMLElement).getBoundingClientRect();

    await title.click();
    // Where its line and its meta are, which the opening button lies over.
    await row.click({position: {x: width / 2, y: 19}});
    await row.click({position: {x: width - 30, y: 19}});

    expect(onOpen).toHaveBeenCalledTimes(3);
  });

  it('shows its actions only while hovered, and they don’t open it', async () => {
    const onOpen = vi.fn<() => void>();
    const onRemove = vi.fn<() => void>();
    await render(
      <ListRow
        title="api"
        onOpen={onOpen}
        actions={
          <button type="button" onClick={onRemove}>
            Remove api
          </button>
        }
      />,
    );
    const remove = page.getByRole('button', {
      name: 'Remove api',
      includeHidden: true,
    });
    const title = page.getByRole('button', {name: 'api', exact: true});

    await userEvent.unhover(title);
    await expect.element(remove).not.toBeVisible();
    await page.getByRole('button', {name: 'api', exact: true}).hover();
    await expect.element(remove).toBeVisible();
    await remove.click();

    expect(onRemove).toHaveBeenCalledOnce();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('shows its one lasting action at all times, before its meta, and it doesn’t open it', async () => {
    const onOpen = vi.fn<() => void>();
    const onRestore = vi.fn<() => void>();
    await render(
      <ListRow
        title="Google auth"
        onOpen={onOpen}
        meta={<span>2d</span>}
        action={
          <RowAction icon={RotateCcw} width={76} onClick={onRestore}>
            Restore
          </RowAction>
        }
      />,
    );
    const restore = page.getByRole('button', {name: 'Restore'});

    await userEvent.unhover(restore);
    await expect.element(restore).toBeVisible();
    const box = restore.element().getBoundingClientRect();
    expect(box.width).toBe(76);
    expect(box.right + 12).toBe(
      page.getByText('2d').element().getBoundingClientRect().left,
    );
    await restore.click();

    expect(onRestore).toHaveBeenCalledOnce();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('shows a lasting action small and muted, its mark before its word', async () => {
    await render(
      <RowAction icon={RotateCcw} onClick={() => {}}>
        Restore
      </RowAction>,
    );

    const restore = page.getByRole('button', {name: 'Restore'}).element();
    expect(styleOf(restore).color).toBe(rgb(MUTED));
    expect(styleOf(restore).fontSize).toBe('12px');
    const mark = restore.firstElementChild!;
    expect(mark.tagName.toLowerCase()).toBe('svg');
    expect(mark.getAttribute('width')).toBe('12');
  });

  it('mutes its title, as a cancelled task’s', async () => {
    await render(<ListRow title="Old idea" muted />);

    expect(styleOf(page.getByText('Old idea').element()).color).toBe(
      rgb(MUTED),
    );
  });

  it('is lit and marked as the one shown when open', async () => {
    await render(<ListRow title="Chat 3" open onOpen={() => {}} />);

    const chat = page.getByRole('button', {name: 'Chat 3'});
    await expect.element(chat).toHaveAttribute('aria-current', 'page');
    const row = chat.element().parentElement as Element;
    expect(styleOf(row).backgroundColor).toBe(rgb(HOVER));
  });

  it('names its meta for assistive tech, green when all are done', async () => {
    await render(
      <ListRow
        title="A worktree for each task"
        meta={
          <RowMeta icon={ListChecks} done label="work items">
            4/4
          </RowMeta>
        }
      />,
    );

    const meta = page.getByLabelText('4/4 work items');
    expect(styleOf(meta.element()).color).toBe(rgb(DONE));
    expect(page.getByRole('button').elements()).toEqual([]);
  });
});

describe('RowMeta in a column', () => {
  it('starts at its column’s left where it is asked to, at its right otherwise', async () => {
    await render(
      <>
        <RowMeta width={80} align="start" label="start">
          1/6
        </RowMeta>
        <RowMeta width={80} label="end">
          1/6
        </RowMeta>
      </>,
    );
    const gapBefore = (name: string) => {
      const cell = page.getByLabelText(name).element();
      const words = document.createRange();
      words.selectNodeContents(cell);
      return (
        words.getBoundingClientRect().left - cell.getBoundingClientRect().left
      );
    };

    expect(gapBefore('1/6 start')).toBe(0);
    expect(gapBefore('1/6 end')).toBeGreaterThan(40);
  });

  it('sits 12 from the next piece of the row’s meta', async () => {
    await render(
      <ListRow
        title="Google auth"
        meta={
          <>
            <RowMeta width={48} label="work items">
              1/6
            </RowMeta>
            <RowMeta width={28}>12m</RowMeta>
          </>
        }
      />,
    );

    const count = page.getByLabelText('1/6 work items').element();
    const age = page.getByText('12m').element();
    expect(
      age.getBoundingClientRect().left - count.getBoundingClientRect().right,
    ).toBe(12);
  });

  it('takes its column’s width, right-aligned, so every row’s meta lines up', async () => {
    await render(
      <div className="flex">
        <RowMeta width={48} label="work items">
          1/6
        </RowMeta>
        <RowMeta>feat</RowMeta>
      </div>,
    );

    /** How far the words end from their meta's right edge. */
    const gapRight = (meta: Element) => {
      const words = document.createRange();
      words.selectNodeContents(meta);
      return (
        meta.getBoundingClientRect().right - words.getBoundingClientRect().right
      );
    };
    const column = page.getByLabelText('1/6 work items').element();
    expect(styleOf(column).width).toBe('48px');
    expect(gapRight(column)).toBeLessThan(1);
    // Without a column it is only as wide as its words.
    expect(gapRight(page.getByText('feat').element())).toBeLessThan(1);
    expect(column.getBoundingClientRect().width).toBe(48);
  });
});

describe('RowMeta with nothing to say', () => {
  it('keeps its column’s width, empty, so the next column stays in line', async () => {
    await render(
      <div className="flex w-200 justify-end" data-testid="row">
        <RowMeta width={48} icon={ListChecks} label="work items" />
        <RowMeta width={28}>12m</RowMeta>
      </div>,
    );

    const row = page.getByTestId('row').element();
    const empty = row.firstElementChild!;
    expect(empty.getBoundingClientRect().width).toBe(48);
    expect(empty.textContent).toBe('');
    expect(empty.querySelector('svg')).toBeNull();
    expect(empty.getAttribute('aria-hidden')).toBe('true');
    expect(page.getByLabelText(/work items/).elements()).toEqual([]);
    expect(
      row.getBoundingClientRect().right -
        page.getByText('12m').element().getBoundingClientRect().left,
    ).toBeGreaterThanOrEqual(28 - 1);
  });

  it('is nothing at all without a column', async () => {
    await render(
      <div data-testid="row">
        <RowMeta icon={ListChecks} />
      </div>,
    );

    expect(page.getByTestId('row').element().childElementCount).toBe(0);
  });
});

describe('RowMeta’s number', () => {
  it('ticks to its new count, as a label’s counts do when something is labelled', async () => {
    function Labelling() {
      const [facts, setFacts] = useState(1);
      return (
        <div>
          <button type="button" onClick={() => setFacts(8)}>
            LabelChip
          </button>
          <RowMeta label="facts">{facts}</RowMeta>
        </div>
      );
    }
    await render(<Labelling />);
    const shown = () => page.getByLabelText(/facts$/).element().textContent;

    expect(shown()).toBe('1');
    await page.getByRole('button', {name: 'LabelChip'}).click();
    const seen = new Set<string>();
    const start = performance.now();
    while (performance.now() - start < 800) {
      seen.add(shown() ?? '');
      await new Promise(requestAnimationFrame);
    }

    expect([...seen].some(n => Number(n) > 1 && Number(n) < 8)).toBe(true);
    expect(shown()).toBe('8');
    await expect.element(page.getByLabelText('8 facts')).toBeVisible();
  });
});
