import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, sameColor, styleOf} from '../../test-utils';
import {KanbanCard} from './KanbanCard';

const CONTROL = '#1a1b1e';

const DASH = '#3a3b40';

// The design's status/done.
const DONE = '#4cb782';

const MUTED = '#8a8b91';

// The design's status/failed.
const FAILED = '#e5534b';

describe('KanbanCard', () => {
  it('keeps inside its column while it glows, however long its words', async () => {
    await render(
      <div className="w-240">
        <KanbanCard
          id="TUK-3"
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
    await expect.element(page.getByText('TUK-3')).toBeVisible();
    const number = page.getByText('TUK-3').element().getBoundingClientRect();
    expect(number.right).toBeLessThanOrEqual(column.right);
  });

  it('cuts what is too long with an ellipsis, keeping inside its column', async () => {
    const long = 'Refresh the Google tokens before every request '.repeat(4);
    await render(
      <div className="w-240">
        <KanbanCard id="TUK-3" title={long} description={long} />
      </div>,
    );

    const title = page.getByRole('button').element();
    const line = parseFloat(styleOf(title).lineHeight);
    // The title wraps to two lines at most, its end cut with an ellipsis.
    expect(styleOf(title).webkitLineClamp).toBe('2');
    expect(title.getBoundingClientRect().height).toBeLessThanOrEqual(2 * line);
    expect(title.scrollHeight).toBeGreaterThan(title.clientHeight);
    // The description stays on its one line, cut the same way.
    const description = page
      .getByText(long.trim(), {exact: false})
      .elements()
      .find(el => el.tagName === 'P')!;
    expect(styleOf(description).textOverflow).toBe('ellipsis');
    expect(description.scrollWidth).toBeGreaterThan(description.clientWidth);
  });

  it('wraps a title of one long word rather than cutting it off at the side', async () => {
    await render(
      <div className="w-240">
        <KanbanCard
          id="TUK-3"
          title="GoogleOAuthCallbackHandlerThatIsFarTooLong"
        />
      </div>,
    );

    const title = page.getByRole('button').element();
    expect(title.scrollWidth).toBeLessThanOrEqual(title.clientWidth);
    expect(title.getBoundingClientRect().height).toBeGreaterThan(
      parseFloat(styleOf(title).lineHeight),
    );
  });

  it('opens its task from its title, with its key, counts, kind and line', async () => {
    const onOpen = vi.fn<() => void>();
    await render(
      <KanbanCard
        id="TUK-3"
        title="Google OAuth client"
        description="Consent URL, token swap and refresh"
        tests={{passed: 2, total: 4}}
        items={{done: 1, total: 3}}
        type="feat"
        event={<span>Ran pnpm test</span>}
        onOpen={onOpen}
      />,
    );
    const card = page.getByRole('article', {name: 'TUK-3 Google OAuth client'});

    await card.getByRole('button', {name: 'Google OAuth client'}).click();

    expect(onOpen).toHaveBeenCalledOnce();
    await expect
      .element(card.getByLabelText('2 of 4 tests passed'))
      .toHaveTextContent('2/4');
    await expect
      .element(card.getByLabelText('1 of 3 work items done'))
      .toHaveTextContent('1/3');
    await expect.element(card.getByText('feat')).toBeVisible();
    await expect.element(card.getByText('Ran pnpm test')).toBeVisible();
  });

  it('has a quiet border, lighter while hovered', async () => {
    await render(<KanbanCard id="TUK-6" title="Store refresh tokens" />);
    const card = page.getByRole('article');

    expect(styleOf(card.element()).borderTopColor).toBe(rgb(CONTROL));
    await card.hover();

    await expect
      .poll(() => styleOf(card.element()).borderTopColor)
      .toBe(rgb(DASH));
  });

  it('gets a red edge and shakes once as a refused move lands it back, glowing or not', async () => {
    await render(
      <div>
        <KanbanCard id="TUK-4" title="Refused" refused />
        <KanbanCard
          id="TUK-3"
          title="Working refused"
          state="working"
          refused
        />
      </div>,
    );

    for (const name of ['TUK-4 Refused', 'TUK-3 Working refused']) {
      const card = page.getByRole('article', {name}).element();
      expect(styleOf(card).borderTopColor).toBe(rgb(FAILED));
      expect(styleOf(card).animationName).toBe('shake');
      expect(card.querySelector('[data-glow]')).toBeNull();
    }
  });

  it('shows its ways on under its event line, pressed without opening it', async () => {
    const onOpen = vi.fn<() => void>();
    const onApprove = vi.fn<() => void>();
    await render(
      <KanbanCard
        id="TUK-3"
        title="Review loop"
        onOpen={onOpen}
        event={<span>2 files are in no commit</span>}
        actions={
          <button type="button" onClick={onApprove}>
            Approve anyway
          </button>
        }
      />,
    );

    const event = page.getByText('2 files are in no commit').element();
    const way = page.getByRole('button', {name: 'Approve anyway'});
    expect(
      way.element().getBoundingClientRect().top >=
        event.getBoundingClientRect().bottom,
    ).toBe(true);
    await way.click();

    expect(onApprove).toHaveBeenCalledOnce();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('has what stops or continues its agent at the end of its event line, pressed without opening it', async () => {
    const onOpen = vi.fn<() => void>();
    const onStop = vi.fn<() => void>();
    await render(
      <div style={{width: 260}}>
        <KanbanCard
          id="TUK-3"
          title="Review loop"
          onOpen={onOpen}
          event={<span>Build stopped by you</span>}
          action={
            <button type="button" className="relative" onClick={onStop}>
              Go
            </button>
          }
        />
      </div>,
    );

    const line = page.getByText('Build stopped by you').element();
    const go = page.getByRole('button', {name: 'Go'});
    const [at, near] = [line, go.element()].map(e => e.getBoundingClientRect());
    expect(near!.left).toBeGreaterThan(at!.right);
    expect(near!.top).toBeLessThan(at!.bottom);
    const card = page.getByRole('article').element().getBoundingClientRect();
    expect(card.right - near!.right).toBeLessThan(16);
    await go.click();

    expect(onStop).toHaveBeenCalledOnce();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('glows amber round its border while its agent works, red and still once it failed', async () => {
    await render(
      <div>
        <KanbanCard id="TUK-3" title="Working" state="working" />
        <KanbanCard id="TUK-1" title="Failed" state="failed" />
      </div>,
    );

    const glowOf = (name: string) =>
      page
        .getByRole('article', {name})
        .element()
        .querySelector('[data-glow]') as Element;
    const border = (el: Element) =>
      styleOf(el.firstElementChild as Element).backgroundImage;
    expect(styleOf(glowOf('TUK-3 Working')).animationName).toBe('glow-spin');
    expect(border(glowOf('TUK-3 Working'))).toContain('rgb(228, 182, 75)');
    expect(styleOf(glowOf('TUK-1 Failed')).animationName).toBe('none');
    expect(border(glowOf('TUK-1 Failed'))).toContain('rgb(229, 83, 75)');
  });

  it('ticks its work items green once all are done', async () => {
    await render(
      <div>
        <KanbanCard id="TUK-1" title="Going" items={{done: 1, total: 2}} />
        <KanbanCard id="TUK-2" title="Done" items={{done: 2, total: 2}} />
      </div>,
    );

    const mark = (label: string) =>
      page.getByLabelText(label).element().querySelector('svg')!;
    expect(sameColor(styleOf(mark('2 of 2 work items done')).color, DONE)).toBe(
      true,
    );
    expect(sameColor(styleOf(mark('1 of 2 work items done')).color, DONE)).toBe(
      false,
    );
  });

  it('is faint once nothing more happens to it', async () => {
    await render(<KanbanCard id="TUK-1" title="Approved" faint />);

    expect(styleOf(page.getByRole('button').element()).color).toBe(rgb(MUTED));
  });
});
