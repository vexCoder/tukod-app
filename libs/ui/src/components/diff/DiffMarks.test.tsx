import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {sameColor, styleOf} from '../../test-utils';
import {DiffTotals, LineCount, PlusMinus, Updating} from './DiffMarks';

const DONE = '#4cb782';
const FAILED = '#e5534b';
const AMBER = '#e4b64b';

describe('LineCount', () => {
  it('marks the thousands, and ticks to a new value', async () => {
    const screen = await render(<LineCount value={1315} />);
    await expect.element(page.getByText('1,315')).toBeVisible();

    await screen.rerender(<LineCount value={1422} />);

    await expect.element(page.getByText('1,422')).toBeVisible();
  });
});

describe('PlusMinus', () => {
  it('says the lines added in green and removed in red, in Iosevka 11', async () => {
    await render(<PlusMinus added={62} removed={4} />);

    const plus = page.getByText('+62').element();
    const minus = page.getByText('−4').element();
    expect(sameColor(styleOf(plus).color, DONE)).toBe(true);
    expect(sameColor(styleOf(minus).color, FAILED)).toBe(true);
    expect(styleOf(plus).fontSize).toBe('11px');
    expect(styleOf(plus).fontFamily).toContain('Iosevka');
    expect(
      minus.getBoundingClientRect().left - plus.getBoundingClientRect().right,
    ).toBe(6);
  });
});

describe('DiffTotals', () => {
  it('says how many files and lines changed', async () => {
    await render(
      <>
        <p>
          <DiffTotals files={7} added={1315} removed={422} />
        </p>
        <p>
          <DiffTotals files={1} added={2} removed={0} />
        </p>
      </>,
    );

    await expect.element(page.getByText('7 files · +1,315 −422')).toBeVisible();
    await expect.element(page.getByText('1 file · +2 −0')).toBeVisible();
  });
});

describe('Updating', () => {
  it('puts a breathing amber dot, 6 round, before what it says', async () => {
    await render(<Updating size="caption">updating as agents work</Updating>);

    const text = page.getByText('updating as agents work').element();
    const dot = text.previousElementSibling!;
    expect(sameColor(styleOf(dot).backgroundColor, AMBER)).toBe(true);
    expect(dot.getBoundingClientRect().width).toBe(6);
    expect(styleOf(dot).borderRadius).not.toBe('0px');
    expect(styleOf(dot).animationName).toBe('breathe');
    expect(styleOf(text).fontSize).toBe('11px');
  });
});
