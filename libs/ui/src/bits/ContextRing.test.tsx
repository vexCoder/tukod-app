import {describe, expect, it} from 'vite-plus/test';
import {render} from 'vitest-browser-react';
import {sameColor, styleOf} from '../test-utils';
import ContextRing, {litOf, TICKS} from './ContextRing';

const NEEDS_YOU = '#e5734f'; // status/needs-you
const lit = () => [...document.querySelectorAll('[data-lit]')];

describe('litOf', () => {
  it('lights a tick for each sixteenth in use, one for any use at all, and all at the end', () => {
    expect([0, 1, 25, 50, 54, 100, 130].map(litOf)).toEqual([
      0, 1, 4, 8, 9, 16, 16,
    ]);
  });
});

describe('ContextRing', () => {
  it('has as many ticks lit as its share, orange once near full', async () => {
    const screen = await render(<ContextRing share={50} />);
    expect(document.querySelectorAll('line')).toHaveLength(TICKS);
    expect(lit()).toHaveLength(8);

    await screen.rerender(<ContextRing share={87} full />);

    expect(lit()).toHaveLength(14);
    await expect
      .poll(() => lit().every(t => sameColor(styleOf(t).stroke, NEEDS_YOU)))
      .toBe(true);
  });
});
