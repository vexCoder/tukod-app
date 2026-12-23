import {afterEach, beforeEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {styleOf} from '../test-utils';
import StatusMark from './StatusMark';

const mark = () => page.getByRole('img', {name: 'W1'});
/** The ring drawn over the faint one, its dash and gap in the mark's own units. */
const ring = () => mark().element().querySelectorAll('circle')[1]!;
const dashes = () =>
  ring().getAttribute('stroke-dasharray')!.split(' ').map(Number);
const offset = () => Number(ring().getAttribute('stroke-dashoffset'));
const check = () => mark().element().querySelector('path')!;

// The ring's length round its stroke's middle: a circle of radius 9.
const ROUND = 2 * Math.PI * 9;

afterEach(() => {
  delete document.documentElement.dataset['motion'];
});

describe('StatusMark', () => {
  describe('with motion', () => {
    beforeEach(() => {
      document.documentElement.dataset['motion'] = 'full';
    });

    it('goes from a dashed ring to an arc going round, then a whole ring with its check', async () => {
      const screen = await render(<StatusMark status="todo" label="W1" />);
      // Eight dashes and their gaps go round once.
      expect(dashes()[0]! + dashes()[1]!).toBeCloseTo(ROUND / 8, 3);
      expect(styleOf(check()).opacity).toBe('0');

      await screen.rerender(<StatusMark status="active" label="W1" />);
      await expect.poll(() => dashes()[0]).toBeCloseTo(ROUND * 0.68, 1);
      const before = offset();
      await expect.poll(offset).not.toBe(before);
      expect(styleOf(check()).opacity).toBe('0');

      await screen.rerender(<StatusMark status="done" label="W1" />);
      await expect.poll(() => dashes()[0]).toBeCloseTo(ROUND, 1);
      await expect.poll(() => dashes()[1]).toBeCloseTo(0, 1);
      expect(styleOf(check()).opacity).toBe('1');
      await expect
        .poll(() => parseFloat(styleOf(check()).strokeDashoffset))
        .toBe(0);
    });
  });

  it('changes at once and stays still under reduced motion', async () => {
    document.documentElement.dataset['motion'] = 'reduce';
    const screen = await render(<StatusMark status="todo" label="W1" />);

    await screen.rerender(<StatusMark status="active" label="W1" />);

    expect(dashes()[0]).toBeCloseTo(ROUND * 0.68, 3);
    await new Promise(done => setTimeout(done, 120));
    expect(offset()).toBe(0);
  });

  it('takes its colour from the text around it, and its size', async () => {
    await render(
      <StatusMark status="done" label="W1" size={12} className="text-failed" />,
    );

    const svg = mark().element();
    expect(svg.getBoundingClientRect().width).toBe(12);
    expect(styleOf(ring()).stroke).toBe(styleOf(svg).color);
  });
});
