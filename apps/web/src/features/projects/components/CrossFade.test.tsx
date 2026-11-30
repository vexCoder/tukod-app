import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {CrossFade} from './CrossFade';

/** The words' own element, once it shows. */
const words = (text: string) =>
  [...document.querySelectorAll('span span')].find(
    span => span.textContent === text,
  );

/**
 * The opacities `text` shows at, frame by frame, for `ms` from now: from the
 * frame it first shows, so a fade in is seen from its start.
 */
function watchOpacity(text: string, ms = 400): Promise<number[]> {
  const seen: number[] = [];
  const until = performance.now() + ms;
  return new Promise(resolve => {
    const frame = () => {
      const element = words(text);
      if (element) seen.push(Number(getComputedStyle(element).opacity));
      if (performance.now() < until) requestAnimationFrame(frame);
      else resolve(seen);
    };
    frame();
  });
}

describe('CrossFade', () => {
  it('stands still on first show', async () => {
    const watched = watchOpacity('pnpm build');
    await render(<CrossFade text="pnpm build" />);

    const seen = await watched;
    expect(seen.length).toBeGreaterThan(0);
    expect(Math.min(...seen)).toBe(1);
  });

  it('fades in on first show when it is new there', async () => {
    const watched = watchOpacity('pnpm build');
    await render(<CrossFade text="pnpm build" appear />);

    const seen = await watched;
    expect(Math.min(...seen)).toBeLessThan(0.5);
    expect(seen.at(-1)).toBe(1);
  });

  it('cross-fades to new words when they change, leaving only the new ones', async () => {
    const screen = await render(<CrossFade text="pnpm build" />);
    await expect.element(page.getByText('pnpm build')).toBeVisible();

    const watched = watchOpacity('pnpm build --filter web');
    await screen.rerender(<CrossFade text="pnpm build --filter web" />);

    const seen = await watched;
    expect(Math.min(...seen)).toBeLessThan(0.5);
    expect(seen.at(-1)).toBe(1);
    // The old ones are gone as the new ones finish showing.
    expect(words('pnpm build')).toBeUndefined();
    expect(screen.container.textContent).toBe('pnpm build --filter web');
  });

  it('stays the same words, without a fade, when they are given again', async () => {
    const screen = await render(<CrossFade text="pnpm build" />);
    await expect.element(page.getByText('pnpm build')).toBeVisible();

    const watched = watchOpacity('pnpm build');
    await screen.rerender(<CrossFade text="pnpm build" className="x" />);

    expect(Math.min(...(await watched))).toBe(1);
    expect(screen.container.textContent).toBe('pnpm build');
  });
});
