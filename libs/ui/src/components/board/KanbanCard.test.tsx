import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, sameColor, styleOf} from '../../test-utils';
import {KanbanCard} from './KanbanCard';

const CONTROL = '#1a1b1e';

const DASH = '#3a3b40';

// The design's status/needs-you.
const NEEDS_YOU = '#e5734f';

// The design's status/failed.
const FAILED = '#e5534b';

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

  it('cuts what is too long with an ellipsis, keeping inside its column', async () => {
    const long = 'Refresh the Google tokens before every request '.repeat(4);
    await render(
      <div className="w-240">
        <KanbanCard
          number={3}
          title={long}
          description={long}
          tags={['GoogleOAuthCallbackHandlerThatIsFarTooLongToFit']}
        />
      </div>,
    );

    const column = document.querySelector('.w-240')!.getBoundingClientRect();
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
    // A tag too long for the card is cut too, inside it.
    const tag = page.getByRole('listitem').element();
    expect(styleOf(tag).textOverflow).toBe('ellipsis');
    expect(tag.getBoundingClientRect().right).toBeLessThanOrEqual(column.right);
  });

  it('wraps a title of one long word rather than cutting it off at the side', async () => {
    await render(
      <div className="w-240">
        <KanbanCard
          number={3}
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

  it('gets a red edge and shakes once as a refused move lands it back, glowing or not', async () => {
    await render(
      <div>
        <KanbanCard number={4} title="Refused" refused />
        <KanbanCard
          number={3}
          title="Working refused"
          state="working"
          refused
        />
      </div>,
    );

    for (const name of ['W4 Refused', 'W3 Working refused']) {
      const card = page.getByRole('article', {name}).element();
      expect(styleOf(card).borderTopColor).toBe(rgb(FAILED));
      expect(styleOf(card).animationName).toBe('shake');
      expect(card.querySelector('[data-glow]')).toBeNull();
    }
  });

  it('shows its ways on under its event line, pressed without opening it', async () => {
    const onOpen = vi.fn<() => void>();
    const onKeepGoing = vi.fn<() => void>();
    await render(
      <KanbanCard
        number={3}
        title="Review loop"
        onOpen={onOpen}
        event={<span>Stopped after 5 rounds</span>}
        actions={
          <button type="button" onClick={onKeepGoing}>
            Keep going
          </button>
        }
      />,
    );

    const event = page.getByText('Stopped after 5 rounds').element();
    const keep = page.getByRole('button', {name: 'Keep going'});
    expect(
      keep.element().getBoundingClientRect().top >=
        event.getBoundingClientRect().bottom,
    ).toBe(true);
    await keep.click();

    expect(onKeepGoing).toHaveBeenCalledOnce();
    expect(onOpen).not.toHaveBeenCalled();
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

  it('warns once its agent’s context is near full, from 85%, in orange', async () => {
    const screen = await render(
      <KanbanCard
        number={3}
        title="Refresh tokens"
        context={{used: 840_000, size: 1_000_000}}
      />,
    );
    const gauge = () => page.getByLabelText(/^Context \d+% used$/);
    await expect.element(gauge()).not.toBeInTheDocument();

    await screen.rerender(
      <KanbanCard
        number={3}
        title="Refresh tokens"
        context={{used: 870_000, size: 1_000_000}}
      />,
    );

    await expect.element(gauge()).toHaveAccessibleName('Context 87% used');
    await expect.element(gauge()).toHaveTextContent('87%');
    expect(sameColor(styleOf(gauge().element()).color, NEEDS_YOU)).toBe(true);
    // Inter 12, last in the counts row.
    expect(styleOf(gauge().element()).fontSize).toBe('12px');
    expect(styleOf(gauge().element()).fontFamily).not.toMatch(/Iosevka/);
  });
});
