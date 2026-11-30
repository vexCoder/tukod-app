import {ListChecks} from 'lucide-react';
import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {ListRow, RowMeta} from './ListRow';

const DONE = '#4cb782';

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

describe('RowMeta’s number', () => {
  it('ticks to its new count, as a tag’s counts do when something is tagged', async () => {
    function Tagging() {
      const [facts, setFacts] = useState(1);
      return (
        <div>
          <button type="button" onClick={() => setFacts(8)}>
            Tag
          </button>
          <RowMeta label="facts">{facts}</RowMeta>
        </div>
      );
    }
    await render(<Tagging />);
    const shown = () => page.getByLabelText(/facts$/).element().textContent;

    expect(shown()).toBe('1');
    await page.getByRole('button', {name: 'Tag'}).click();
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
