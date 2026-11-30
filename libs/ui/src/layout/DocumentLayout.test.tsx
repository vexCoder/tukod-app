import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {Area, box, byText, padding} from '../test-layout';
import {DocumentLayout} from './DocumentLayout';

// The measurements are the design's (design/tukod.figcraft, Screens).

describe('DocumentLayout', () => {
  it('pads the page 28, 48 and 40, with 32 between its head and each section, filling the width', async () => {
    await render(
      <Area width={1000}>
        <DocumentLayout
          notice="The task didn’t start"
          head={<h1>Google auth</h1>}
        >
          <section>Goals</section>
          <section>Milestones</section>
        </DocumentLayout>
      </Area>,
    );

    const notice = page.getByRole('alert').element();
    const head = byText('Google auth');
    const goals = byText('Goals');
    const milestones = byText('Milestones');
    expect(padding(head.parentElement!)).toEqual([28, 48, 40, 48]);
    expect(box(head).top - box(notice).bottom).toBe(32);
    expect(box(goals).top - box(head).bottom).toBe(32);
    expect(box(milestones).top - box(goals).bottom).toBe(32);
    expect(box(goals).width).toBe(1000 - 2 * 48);
  });

  it('puts a banner across the top, the page’s full width, 28 over its head', async () => {
    await render(
      <Area width={1000}>
        <DocumentLayout
          banner={<section>Cancelled 3 days ago.</section>}
          head={<h1>Google auth</h1>}
        />
      </Area>,
    );

    const banner = byText('Cancelled 3 days ago.');
    const head = byText('Google auth');
    const area = box(banner.parentElement!);
    expect(box(banner).top).toBe(area.top);
    expect(box(banner).left).toBe(area.left);
    expect(box(banner).width).toBe(1000);
    expect(box(head).top - box(banner).bottom).toBe(28);
  });

  it('drops its sides to 24 below 720 wide, so nothing scrolls sideways', async () => {
    await render(
      <Area width={600}>
        <DocumentLayout head={<h1>Google auth</h1>} />
      </Area>,
    );

    const head = byText('Google auth');
    expect(padding(head.parentElement!)).toEqual([28, 24, 40, 24]);
  });
});
