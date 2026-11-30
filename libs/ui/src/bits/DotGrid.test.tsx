import {useState} from 'react';
import {describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import DotGrid from './DotGrid';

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
