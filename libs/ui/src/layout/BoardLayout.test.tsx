import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {Area, box, byText, padding} from '../test-layout';
import {BoardLayout} from './BoardLayout';

// The measurements are the design's (design/tukod.figcraft, Screens).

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
