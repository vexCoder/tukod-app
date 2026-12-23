import {describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {Area, box, byText, padding} from '../test-layout';
import {BoardLayout} from './BoardLayout';

// The measurements are the design's (design/tukod.figcraft, Screens).

/** Every style rule on the page, in and out of its layers. */
function rules(within: Array<CSSStyleSheet | CSSGroupingRule>): CSSStyleRule[] {
  return within.flatMap(group =>
    [...group.cssRules].flatMap(rule => [
      ...(rule instanceof CSSStyleRule ? [rule] : []),
      ...rules('cssRules' in rule ? [rule as CSSGroupingRule] : []),
    ]),
  );
}

describe('BoardLayout', () => {
  it('pads its columns 12 above and 14 at the sides and below, under its notice', async () => {
    await render(
      <Area>
        <BoardLayout notice={['W1 didn’t start: no prompt', 'W2 didn’t start']}>
          <div>Columns</div>
        </BoardLayout>
      </Area>,
    );

    const notice = page.getByRole('alert');
    await expect
      .element(notice)
      .toHaveTextContent('W1 didn’t start: no promptW2 didn’t start');
    expect(padding(notice.element())).toEqual([12, 14, 0, 14]);
    expect(padding(byText('Columns').parentElement!)).toEqual([12, 14, 14, 14]);
  });

  it('fills the page with its columns', async () => {
    await render(
      <Area height={600}>
        <BoardLayout>
          <div>Columns</div>
        </BoardLayout>
      </Area>,
    );

    expect(box(byText('Columns').parentElement!).height).toBe(600);
  });

  describe('with more columns than fit', () => {
    /** The columns' own scroll area. */
    const columns = () => byText('Columns').parentElement!.parentElement!;
    const wide = (height: number) => (
      <Area width={500} height={300}>
        <BoardLayout notice="W1 didn’t start" toast={<p>Refused</p>}>
          <div style={{width: 900, height}}>Columns</div>
        </BoardLayout>
      </Area>
    );

    it('ends the last column 14 off the edge, as the first starts', async () => {
      await render(wide(100));
      const all = byText('Columns');

      expect(box(all).left - box(columns()).left).toBe(14);
      columns().scrollLeft = 10_000;
      expect(box(columns()).right - box(all).right).toBe(14);
    });

    it('scrolls them sideways with the wheel, the notice and the toast staying', async () => {
      await render(wide(100));
      const [notice, toast] = [byText('W1 didn’t start'), byText('Refused')];
      const middle = () => box(toast).left + box(toast).width / 2;
      await expect.poll(() => middle() - box(columns()).left).toBe(250);
      const left = box(notice).left;

      await userEvent.wheel(columns(), {delta: {y: 200}});

      await expect.poll(() => columns().scrollLeft).toBe(200);
      expect(middle() - box(columns()).left).toBe(250);
      expect(box(notice).left).toBe(left);
    });

    // Headless Chromium draws no scrollbars, so this reads the style for it.
    it('shows the sideways scrollbar without the pointer over it', async () => {
      await render(wide(100));

      const thumbs = rules([...document.styleSheets])
        .filter(rule => rule.selectorText.includes('-thumb:horizontal'))
        .filter(rule => columns().matches(rule.selectorText.split('::')[0]!));
      expect(thumbs.map(rule => rule.style.backgroundColor)).toEqual([
        'var(--color-strong)',
      ]);
    });
  });

  it('puts a banner across the top, the page’s full width, over its notice and columns', async () => {
    await render(
      <Area width={1000}>
        <BoardLayout
          banner={<section>Cancelled 3 days ago.</section>}
          notice="W1 didn’t start"
        >
          <div>Columns</div>
        </BoardLayout>
      </Area>,
    );

    const banner = byText('Cancelled 3 days ago.');
    const area = box(banner.parentElement!);
    expect(box(banner).top).toBe(area.top);
    expect(box(banner).width).toBe(1000);
    const line = byText('W1 didn’t start');
    // Once the line has risen into place.
    await expect.poll(() => box(line).top - box(banner).bottom).toBe(12);
  });
});
