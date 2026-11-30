import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {box, byText} from '../test-layout';
import {styleOf} from '../test-utils';
import {Sidebar} from './Sidebar';

// The measurements are the design's (design/tukod.figcraft, size/sidebar and
// size/windowBar).

describe('Sidebar', () => {
  it('names its project and branch in a head as high as the window bar, then its pages', async () => {
    await render(
      <div style={{display: 'flex', height: 600}}>
        <Sidebar
          title="tukod"
          branch="dev"
          actions={<button type="button">New task</button>}
        >
          <a href="#overview">Overview</a>
        </Sidebar>
      </div>,
    );

    const sidebar = page.getByRole('navigation', {name: 'tukod pages'});
    expect(box(sidebar.element()).width).toBe(228);
    expect(styleOf(sidebar.element()).borderRightWidth).toBe('1px');
    const head = byText('tukod').parentElement!;
    expect(box(head).height).toBe(36);
    expect(styleOf(byText('dev')).fontFamily).toMatch(/Iosevka/);
    // Its actions sit at the end of its head.
    const actions = box(page.getByRole('button', {name: 'New task'}).element());
    expect(actions.right).toBeGreaterThan(box(byText('dev')).right + 100);
    expect(box(byText('Overview')).top).toBeGreaterThanOrEqual(
      box(head).bottom,
    );
  });
});
