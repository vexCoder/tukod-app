import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {Area, area, box, byText} from '../test-layout';
import {styleOf} from '../test-utils';
import {CenteredLayout} from './CenteredLayout';

// The measurements are the design's (design/tukod.figcraft, Screens).

describe('CenteredLayout', () => {
  it('centres its parts across, 218 down the page and 12 apart, over its backdrop', async () => {
    await render(
      <Area width={1380} height={864}>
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
    // It rises in; once it has, its parts sit where the design puts them.
    await expect.poll(() => mark().top - box(area()).top).toBe(218);
    const title = box(byText('Add your first project'));
    const text = box(byText('Point tukod at a git repo.'));
    expect(title.top - mark().bottom).toBe(12);
    expect(text.top - title.bottom).toBe(12);
    // Each part keeps its own size, centred across the page.
    const middle = box(area()).left + 1380 / 2;
    expect(mark().width).toBe(28);
    for (const part of [mark(), title, text]) {
      expect(part.left + part.width / 2).toBeCloseTo(middle, 0);
    }
    // The backdrop fills the page behind it, and takes no room from it.
    const behind = page.getByTestId('backdrop').element().parentElement!;
    expect([box(behind).width, box(behind).height]).toEqual([1380, 864]);
    expect(styleOf(behind).position).toBe('absolute');
    expect(
      behind.compareDocumentPosition(welcome.element()) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});
