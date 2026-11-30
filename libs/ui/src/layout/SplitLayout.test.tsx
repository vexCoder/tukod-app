import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {Area, area, box, byText, padding} from '../test-layout';
import {SplitLayout} from './SplitLayout';

// The measurements are the design's (design/tukod.figcraft, Screens).

describe('SplitLayout', () => {
  it('lays the main column beside its 320-wide panel', async () => {
    await render(
      <Area width={1152}>
        <SplitLayout
          label="W1 Refresh tokens"
          notice="It didn’t start"
          side={<aside aria-label="Properties">Status</aside>}
        >
          <h1>Refresh tokens</h1>
          <p>Comments</p>
        </SplitLayout>
      </Area>,
    );

    const main = page.getByRole('article', {name: 'W1 Refresh tokens'});
    expect(padding(main.element())).toEqual([28, 56, 40, 56]);
    const notice = main.getByRole('alert').element();
    expect(box(byText('Refresh tokens')).top - box(notice).bottom).toBe(28);
    expect(
      box(byText('Comments')).top - box(byText('Refresh tokens')).bottom,
    ).toBe(28);
    const side = page
      .getByRole('complementary', {name: 'Properties'})
      .element().parentElement!;
    expect(box(side).width).toBe(320);
    expect(padding(side)).toEqual([24, 20, 24, 20]);
    expect(box(main.element()).width).toBe(1152 - 320);
  });

  it('keeps its panel in view as the page scrolls', async () => {
    await render(
      <Area height={400}>
        <SplitLayout label="W1" side={<p>Status</p>}>
          <div style={{height: 2000}}>Comments</div>
        </SplitLayout>
      </Area>,
    );
    const top = box(area()).top;

    area().scrollTop = 1000;

    await expect.poll(() => area().scrollTop).toBe(1000);
    expect(box(byText('Status').parentElement!).top).toBe(top);
  });

  it('puts a banner across the top, over both columns', async () => {
    await render(
      <Area width={1152}>
        <SplitLayout
          label="W1 Refresh tokens"
          banner={<section>Cancelled 3 days ago.</section>}
          side={<aside aria-label="Properties">Status</aside>}
        >
          <h1>Refresh tokens</h1>
        </SplitLayout>
      </Area>,
    );

    const banner = byText('Cancelled 3 days ago.');
    const main = page.getByRole('article', {name: 'W1 Refresh tokens'});
    expect(box(banner).width).toBe(1152);
    expect(box(banner).top).toBe(box(banner.parentElement!).top);
    expect(box(main.element()).top).toBe(box(banner).bottom);
    const side = page
      .getByRole('complementary', {name: 'Properties'})
      .element().parentElement!;
    expect(box(side).top).toBe(box(banner).bottom);
  });
});
