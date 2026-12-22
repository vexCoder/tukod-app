import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {Area, area, box, byText} from '../test-layout';
import {styleOf} from '../test-utils';
import {CenteredLayout} from './CenteredLayout';

// The measurements are the design's (design/tukod.figcraft, Screens).

describe('CenteredLayout', () => {
  it('centres its parts on the window, 24 above the page’s centre, 12 apart, over its backdrop', async () => {
    await render(
      <Area width={1440} height={864}>
        <CenteredLayout
          labelledBy="welcome"
          backdrop={<canvas data-testid="backdrop" />}
        >
          {/* A part of its own size, like the icon or the button. */}
          <span data-testid="mark" style={{width: 28, height: 28}} />
          <h1 id="welcome">Add your first project</h1>
          <p>Point tukod at a git repo.</p>
        </CenteredLayout>
      </Area>,
    );

    const welcome = page.getByRole('region', {name: 'Add your first project'});
    await expect.element(welcome).toBeVisible();
    const mark = () => box(page.getByTestId('mark').element());
    const block = () => box(welcome.element());
    // It rises in; once it has, the block's centre is the window's: half the
    // top line above the page's centre. No rail is beside it.
    await expect
      .poll(() => block().top + block().height / 2 - box(area()).top)
      .toBeCloseTo(864 / 2 - 24, 0);
    expect(block().left + block().width / 2 - box(area()).left).toBeCloseTo(
      1440 / 2,
      0,
    );
    expect(block().width).toBe(440);
    const title = box(byText('Add your first project'));
    const text = box(byText('Point tukod at a git repo.'));
    expect(title.top - mark().bottom).toBe(12);
    expect(text.top - title.bottom).toBe(12);
    // Each part keeps its own size, centred in the block.
    const middle = block().left + block().width / 2;
    expect(mark().width).toBe(28);
    for (const part of [mark(), title, text]) {
      expect(part.left + part.width / 2).toBeCloseTo(middle, 0);
    }
    // The backdrop fills the page behind it, and takes no room from it.
    const behind = page.getByTestId('backdrop').element().parentElement!;
    expect([box(behind).width, box(behind).height]).toEqual([1440, 864]);
    expect(styleOf(behind).position).toBe('absolute');
    expect(
      behind.compareDocumentPosition(welcome.element()) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // Over the backdrop, a dark scrim calms the middle, on the window's centre.
    const scrim = behind.querySelector('[data-scrim]')!;
    expect(styleOf(scrim).backgroundImage).toContain(
      'radial-gradient(600px 380px at 50% calc(50% - 24px)',
    );
    // As dark under the ends of the lines as in the middle: 35% of
    // 600 is about where the 440 wide block ends.
    expect(styleOf(scrim).backgroundImage).toMatch(/ 0\.88\) 35%, /);
  });
});
