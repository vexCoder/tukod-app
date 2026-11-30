import {MotionConfig} from 'motion/react';
import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {tokensOf} from './context';
import {TickUp} from './TickUp';

const shown = () => page.getByTestId('count').element().textContent;

describe('TickUp', () => {
  it('counts up from nothing as it shows, written as asked', async () => {
    const seen = new Set<string>();
    await render(
      <span data-testid="count">
        <TickUp value={538_400} format={tokensOf} />
      </span>,
    );

    await expect
      .poll(() => {
        seen.add(shown()!);
        return shown();
      })
      .toBe('538.4K');
    expect([...seen].some(text => text !== '538.4K')).toBe(true);
  });

  it('ticks on to a new value from where it is', async () => {
    const screen = await render(
      <span data-testid="count">
        <TickUp value={54} format={n => `${Math.round(n)}%`} />
      </span>,
    );
    await expect.poll(shown).toBe('54%');

    await screen.rerender(
      <span data-testid="count">
        <TickUp value={61} format={n => `${Math.round(n)}%`} />
      </span>,
    );

    await expect.poll(shown).toBe('61%');
  });

  it('shows its value at once with reduced motion', async () => {
    await render(
      <MotionConfig reducedMotion="always">
        <span data-testid="count">
          <TickUp value={538_400} format={tokensOf} />
        </span>
      </MotionConfig>,
    );

    expect(shown()).toBe('538.4K');
  });
});
