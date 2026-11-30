import {describe, expect, it} from 'vite-plus/test';
import {render} from 'vitest-browser-react';
import {Area, byText, padding} from '../test-layout';
import {EmptyLayout} from './EmptyLayout';

// The measurements are the design's (design/tukod.figcraft, Screens).

describe('EmptyLayout', () => {
  it('pads its empty state 28 above, 48 each side and 40 below', async () => {
    await render(
      <Area>
        <EmptyLayout>
          <p>This task is gone</p>
        </EmptyLayout>
      </Area>,
    );

    expect(padding(byText('This task is gone').parentElement!)).toEqual([
      28, 48, 40, 48,
    ]);
  });
});
