import {afterEach, describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {prefersReducedMotion} from './motion';
import {useRoleColor, useTheme} from './theme';

const html = document.documentElement;

afterEach(() => {
  vi.restoreAllMocks();
  delete html.dataset['theme'];
  delete html.dataset['textSize'];
  delete html.dataset['motion'];
});

/** The theme, and two roles' values in it, as a component sees them. */
function Shown() {
  const theme = useTheme();
  const app = useRoleColor('app');
  const ink = useRoleColor('accent-ink');
  return <p data-testid="shown">{`${theme} ${app} ${ink}`}</p>;
}

const shown = () => page.getByTestId('shown');

describe('the theme', () => {
  it('is Dark until the page says Wove, and its roles follow it at once', async () => {
    await render(<Shown />);
    await expect.element(shown()).toHaveTextContent('dark #050505 #e6e6e8');

    html.dataset['theme'] = 'wove';
    await expect.element(shown()).toHaveTextContent('wove #f3f0e9 #7f530e');

    html.dataset['theme'] = 'dark';
    await expect.element(shown()).toHaveTextContent('dark #050505 #e6e6e8');
  });

  it("draws the page in the theme's colours", async () => {
    html.dataset['theme'] = 'wove';
    await render(
      <p data-testid="text" className="bg-app text-fg">
        paper
      </p>,
    );

    const style = getComputedStyle(page.getByTestId('text').element());
    expect(style.backgroundColor).toBe('rgb(243, 240, 233)');
    expect(style.color).toBe('rgb(23, 21, 15)');
  });
});

describe('text size', () => {
  it('moves every size in the type scale a pixel down or up', async () => {
    await render(
      <>
        <p data-testid="caption" className="text-caption">
          a
        </p>
        <p data-testid="body" className="text-body">
          b
        </p>
        <p data-testid="display" className="text-display">
          c
        </p>
      </>,
    );
    const sizes = () =>
      ['caption', 'body', 'display'].map(
        id => getComputedStyle(page.getByTestId(id).element()).fontSize,
      );
    expect(sizes()).toEqual(['11px', '13px', '22px']);

    html.dataset['textSize'] = 'small';
    expect(sizes()).toEqual(['10px', '12px', '21px']);

    html.dataset['textSize'] = 'large';
    expect(sizes()).toEqual(['12px', '14px', '23px']);
  });
});

describe('reduced motion', () => {
  it("goes by the page's data-motion when it has one, both ways", async () => {
    await render(
      <>
        <span data-testid="dot" className="animate-breathe" />
        <span data-testid="moves" className="motion-safe:translate-x-4" />
        <span data-testid="still" className="motion-reduce:opacity-50" />
      </>,
    );
    const animation = () =>
      getComputedStyle(page.getByTestId('dot').element()).animationName;
    const moved = () =>
      getComputedStyle(page.getByTestId('moves').element()).translate;
    const faded = () =>
      getComputedStyle(page.getByTestId('still').element()).opacity;
    // The system says the other way each time, and the page's wins.
    const system = (reduce: boolean) =>
      vi
        .spyOn(window, 'matchMedia')
        .mockReturnValue({matches: reduce} as MediaQueryList);

    html.dataset['motion'] = 'reduce';
    system(false);
    expect(prefersReducedMotion()).toBe(true);
    expect(animation()).toBe('none');
    expect(moved()).toBe('none');
    expect(faded()).toBe('0.5');

    html.dataset['motion'] = 'full';
    system(true);
    expect(prefersReducedMotion()).toBe(false);
    expect(animation()).toBe('breathe');
    expect(moved()).toBe('4px');
    expect(faded()).toBe('1');
  });

  it("goes by the system's setting without one", async () => {
    const system = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    await render(<span data-testid="dot" className="animate-breathe" />);

    expect(prefersReducedMotion()).toBe(system);
    expect(
      getComputedStyle(page.getByTestId('dot').element()).animationName,
    ).toBe(system ? 'none' : 'breathe');
  });
});
