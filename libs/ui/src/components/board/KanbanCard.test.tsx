import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {KanbanCard} from './KanbanCard';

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
