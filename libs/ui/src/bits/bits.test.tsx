import {useState} from 'react';
import {describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {styleOf} from '../test-utils';
import DecryptedText, {scrambled} from './DecryptedText';
import DotGrid from './DotGrid';
import FaultyTerminal from './FaultyTerminal';
import SplitText from './SplitText';

describe('scrambled', () => {
  it('keeps the settled letters and the spaces, and scrambles the rest', () => {
    // The random pick is always the first letter, a.
    expect(scrambled('It is production', 4, () => 0)).toBe('It ia aaaaaaaaaa');
    expect(scrambled('It is', 5, () => 0)).toBe('It is');
  });
});

describe('DecryptedText', () => {
  function Changing() {
    const [text, setText] = useState('It is staging');
    return (
      <div>
        <button type="button" onClick={() => setText('It is production now')}>
          Change
        </button>
        <DecryptedText text={text} />
      </div>
    );
  }

  it('shows its first words at once', async () => {
    await render(<Changing />);

    const shown = page.getByText('It is staging');
    await expect.element(shown).toBeVisible();
    expect(shown.element().hasAttribute('data-decrypting')).toBe(false);
  });

  it('plays new words in through scrambled letters, then settles on them', async () => {
    await render(<Changing />);
    const shown = () =>
      page.getByRole('button', {name: 'Change'}).element().nextElementSibling!;

    await page.getByRole('button', {name: 'Change'}).click();

    expect(shown().hasAttribute('data-decrypting')).toBe(true);
    expect(shown().textContent).not.toBe('It is production now');
    expect(shown().textContent).toHaveLength('It is production now'.length);
    await expect.poll(() => shown().textContent).toBe('It is production now');
    expect(shown().hasAttribute('data-decrypting')).toBe(false);
  });
});

describe('SplitText', () => {
  it('brings its words in one after another', async () => {
    await render(<SplitText text="Add your first project" />);

    const words = [...document.querySelectorAll('span.inline-block')];
    expect(words.map(w => w.textContent)).toEqual([
      'Add ',
      'your ',
      'first ',
      'project',
    ]);
    const opacity = (at: number) => Number(styleOf(words[at]!).opacity);
    // The last word is still coming in once the first is in.
    await expect.poll(() => opacity(0)).toBe(1);
    expect(opacity(3)).toBeLessThan(1);
    await expect.poll(() => opacity(3)).toBe(1);
    expect(words.map(w => w.parentElement?.textContent).at(0)).toBe(
      'Add your first project',
    );
  });
});

describe('DotGrid', () => {
  /** How bright the dot at (x, y) is, from its red channel. */
  function dotAt(canvas: HTMLCanvasElement, x: number, y: number): number {
    const ratio = window.devicePixelRatio || 1;
    const [r] = canvas
      .getContext('2d')!
      .getImageData(Math.round(x * ratio), Math.round(y * ratio), 1, 1).data;
    return r ?? 0;
  }

  it('draws a faint grid of dots, brighter by the pointer', async () => {
    await render(
      <div data-testid="canvas" className="relative h-200 w-400">
        <DotGrid gap={20} size={2} reach={60} />
      </div>,
    );
    const canvas = document.querySelector<HTMLCanvasElement>(
      'canvas[data-dot-grid]',
    )!;
    expect(canvas.getAttribute('aria-hidden')).toBe('true');
    await expect.poll(() => dotAt(canvas, 10, 10)).toBeGreaterThan(0);
    const far = dotAt(canvas, 390, 190);
    expect(dotAt(canvas, 10, 10)).toBe(far);

    await userEvent.hover(page.getByTestId('canvas'), {
      position: {x: 12, y: 12},
    });

    await expect.poll(() => dotAt(canvas, 10, 10)).toBeGreaterThan(far);
    expect(dotAt(canvas, 390, 190)).toBe(far);
  });
});

describe('DotGrid, on a canvas that pans and zooms', () => {
  it('draws its dots from the view’s origin, as far apart as its zoom makes them', async () => {
    function Panning() {
      const [view, setView] = useState({x: 0, y: 0, zoom: 1});
      return (
        <div>
          <button type="button" onClick={() => setView({x: 7, y: 9, zoom: 2})}>
            Pan
          </button>
          <div className="relative h-100 w-200">
            <DotGrid gap={20} size={2} view={view} />
          </div>
        </div>
      );
    }
    await render(<Panning />);
    const canvas = document.querySelector<HTMLCanvasElement>(
      'canvas[data-dot-grid]',
    )!;
    const at = (x: number, y: number) => {
      const ratio = window.devicePixelRatio || 1;
      return canvas
        .getContext('2d')!
        .getImageData(Math.round(x * ratio), Math.round(y * ratio), 1, 1)
        .data[3]!;
    };

    await expect.poll(() => at(20, 20)).toBeGreaterThan(0);
    await page.getByRole('button', {name: 'Pan'}).click();

    // Now 40 apart, from (7, 9).
    await expect.poll(() => at(47, 49)).toBeGreaterThan(0);
    expect(at(20, 20)).toBe(0);
    expect(at(27, 29)).toBe(0);
  });
});

describe('DotGrid, zoomed far out', () => {
  it('leaves dots out rather than crowd them closer than 6px', async () => {
    await render(
      <div className="relative h-100 w-200">
        <DotGrid gap={12} size={1} view={{x: 0, y: 0, zoom: 0.01}} />
      </div>,
    );
    const canvas = document.querySelector<HTMLCanvasElement>(
      'canvas[data-dot-grid]',
    )!;
    const lit = () => {
      const {data} = canvas
        .getContext('2d')!
        .getImageData(0, 0, canvas.width, 1);
      let count = 0;
      for (let at = 3; at < data.length; at += 4) if (data[at]! > 0) count += 1;
      return count;
    };

    await expect.poll(lit).toBeGreaterThan(0);
    const ratio = window.devicePixelRatio || 1;
    // A dot is a pixel or so wide, at least 6px apart.
    expect(lit()).toBeLessThanOrEqual(Math.ceil((200 / 6) * 2 * ratio));
  });
});

describe('FaultyTerminal', () => {
  it('runs its screen behind what is over it, unseen by assistive tech', async () => {
    const shown = await render(
      <div className="relative h-300 w-500">
        <FaultyTerminal />
      </div>,
    );
    const canvas = document.querySelector('canvas[data-faulty-terminal]')!;

    await expect
      .poll(() => canvas.getAttribute('data-faulty-terminal'))
      .toBe('running');
    expect(canvas.getAttribute('aria-hidden')).toBe('true');
    expect(styleOf(canvas).pointerEvents).toBe('none');
    await shown.unmount();
  });
});
