import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {box, byText} from '../test-layout';
import {styleOf} from '../test-utils';
import {SidebarSection} from '../components/navigation/SidebarItem';
import {Sidebar} from './Sidebar';

// The measurements are the design's (design/tukod.figcraft, size/sidebar and
// size/windowBar).

describe('Sidebar', () => {
  it('names its project in a head as high as the window bar, 20 in, its pages 12 below', async () => {
    await render(
      <div style={{display: 'flex', height: 600}}>
        <Sidebar
          title="tukod"
          actions={<button type="button">New task</button>}
        >
          <a href="#overview">Overview</a>
        </Sidebar>
      </div>,
    );

    const sidebar = page.getByRole('navigation', {name: 'tukod pages'});
    const edge = box(sidebar.element());
    expect(edge.width).toBe(228);
    expect(styleOf(sidebar.element()).borderRightWidth).toBe('1px');
    const head = byText('tukod').parentElement!;
    expect(box(head).height).toBe(48);
    expect(box(byText('tukod')).left - edge.left).toBe(20);
    // Its actions sit at the end of its head, 16 from its divider.
    const actions = box(page.getByRole('button', {name: 'New task'}).element());
    expect(edge.right - 1 - actions.right).toBe(16);
    expect(box(byText('Overview')).top - box(head).bottom).toBe(12);
  });

  it('leaves a section that comes first to its own room above', async () => {
    await render(
      <Sidebar title="tukod">
        <SidebarSection title="Tasks">
          <a href="#list">List</a>
        </SidebarSection>
      </Sidebar>,
    );

    const head = byText('tukod').parentElement!;
    const heading = page.getByRole('button', {name: 'Tasks'}).element();
    expect(box(heading).top - box(head).bottom).toBe(2);
  });
});
