import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {box} from '../test-layout';
import {styleOf} from '../test-utils';
import {RailProject} from '../components/navigation/RailSlot';
import {Rail} from './Rail';

// The measurements are the design's (design/tukod.figcraft, size/rail).

describe('Rail', () => {
  it('runs the full height, 60 wide, its projects at the top and its own places at the bottom', async () => {
    await render(
      <div style={{display: 'flex', height: 600}}>
        <Rail footer={<button type="button">Settings</button>}>
          <button type="button">tukod</button>
        </Rail>
      </div>,
    );

    const rail = page.getByRole('navigation', {name: 'Projects'}).element();
    expect(box(rail).width).toBe(60);
    expect(box(rail).height).toBe(600);
    expect(styleOf(rail).borderRightWidth).toBe('1px');
    const project = box(page.getByRole('button', {name: 'tukod'}).element());
    const settings = box(
      page.getByRole('button', {name: 'Settings'}).element(),
    );
    // Its first slot starts at the top, on the window bar's 48 line.
    expect(project.top - box(rail).top).toBe(0);
    expect(box(rail).bottom - settings.bottom).toBe(4);
  });

  it('never scrolls sideways: its slots fit inside its divider', async () => {
    await render(
      <div style={{display: 'flex', height: 600}}>
        <Rail>
          <RailProject projectKey="LHQ" name="linkhq" open />
          <RailProject projectKey="TUK" name="tukod" activity="working" />
        </Rail>
      </div>,
    );

    const rail = page.getByRole('navigation', {name: 'Projects'}).element();
    await expect.element(page.getByText('LHQ')).toBeVisible();
    expect(rail.scrollWidth).toBe(rail.clientWidth);
    expect(styleOf(rail).overflowX).toBe('hidden');
  });

  it('scrolls its projects when there are more than fit', async () => {
    await render(
      <div style={{display: 'flex', height: 200}}>
        <Rail>
          {Array.from({length: 20}, (_, i) => (
            <button key={i} type="button" style={{height: 40}}>
              P{i}
            </button>
          ))}
        </Rail>
      </div>,
    );

    const rail = page.getByRole('navigation', {name: 'Projects'}).element();
    expect(box(rail).height).toBe(200);
    expect(rail.scrollHeight).toBeGreaterThan(rail.clientHeight);
    expect(styleOf(rail).overflowY).toBe('auto');
  });
});
