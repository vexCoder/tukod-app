import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {AgentSwitch} from './AgentSwitch';

const MUTED = '#8a8b91';

describe('AgentSwitch', () => {
  it.each([
    [true, 'Stop Build', 'square'],
    [false, 'Continue Build', 'play'],
  ])(
    'running %s: a solid muted icon, named only by its tooltip',
    async (running, does, icon) => {
      const onClick = vi.fn<() => void>();
      await render(
        <AgentSwitch name="Build" running={running} onClick={onClick} />,
      );

      const button = page.getByRole('button', {name: does});
      await expect.element(button).toHaveAttribute('title', does);
      expect(button.element().textContent).toBe('');
      const glyph = button.element().querySelector('svg')!;
      expect(glyph.classList).toContain(`lucide-${icon}`);
      expect(styleOf(glyph).fill).toBe(rgb(MUTED));
      expect(styleOf(button.element()).opacity).toBe('1');
      await button.click();

      expect(onClick).toHaveBeenCalledOnce();
    },
  );

  it('ignores presses until what it does has settled', async () => {
    let settle!: () => void;
    const onClick = vi.fn<() => Promise<void>>(
      () => new Promise<void>(resolve => (settle = resolve)),
    );
    await render(<AgentSwitch name="Build" running onClick={onClick} />);
    const button = page.getByRole('button', {name: 'Stop Build'});

    await button.click();
    (button.element() as HTMLElement).click();
    expect(onClick).toHaveBeenCalledOnce();
    settle();

    await expect
      .poll(() => {
        (button.element() as HTMLElement).click();
        return onClick.mock.calls.length;
      })
      .toBeGreaterThan(1);
  });
});
