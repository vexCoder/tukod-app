import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {styleOf} from '../../test-utils';
import {ChangesFiles, ChangesLayout, ChangesSection} from './ChangesLayout';

/** The page at a width, filling a fixed height as the app's page does. */
function Page({
  width = 1152,
  view = 'whole',
  label = 'Whole task',
}: {
  width?: number;
  view?: string;
  label?: string;
}) {
  return (
    <div style={{width, height: 400}}>
      <ChangesLayout
        list={<p>The list</p>}
        label={label}
        view={view}
        notice="The diff couldn’t be read."
      >
        <div style={{height: 3000}}>Files</div>
      </ChangesLayout>
    </div>
  );
}

const right = (name = 'Whole task') => page.getByRole('region', {name});

describe('ChangesLayout', () => {
  it('puts the list down the left, 320 wide, and the picked one’s changes beside it', async () => {
    await render(<Page />);

    const list = page.getByText('The list').element().parentElement!;
    expect(list.getBoundingClientRect().width).toBe(320);
    expect(styleOf(list).borderRightWidth).toBe('1px');
    expect(right().element().getBoundingClientRect().width).toBe(1152 - 320);
    await expect
      .element(right().getByRole('alert'))
      .toHaveTextContent('The diff couldn’t be read.');
  });

  it('narrows the list to 280 on a narrow page', async () => {
    await render(<Page width={800} />);

    const list = page.getByText('The list').element().parentElement!;
    expect(list.getBoundingClientRect().width).toBe(280);
  });

  it('scrolls the right side on its own, keeping its scroll while it shows the same one, and starting a new one at its top', async () => {
    const screen = await render(<Page />);
    const side = right().element();

    side.scrollTop = 900;
    await screen.rerender(<Page />);
    expect(side.scrollTop).toBe(900);
    await screen.rerender(<Page view="W1" label="W1 Google OAuth client" />);

    expect(right('W1 Google OAuth client').element().scrollTop).toBe(0);
  });
});

describe('ChangesFiles', () => {
  it('stacks the files with no space between them', async () => {
    await render(
      <ChangesFiles>
        <p>One</p>
        <p>Two</p>
      </ChangesFiles>,
    );

    const one = page.getByText('One').element().getBoundingClientRect();
    const two = page.getByText('Two').element().getBoundingClientRect();
    expect(two.top - one.bottom).toBe(0);
  });
});

describe('ChangesSection', () => {
  it('heads a work item’s changes with their totals, what is working on them and where to see more', async () => {
    await render(
      <ChangesSection
        files={3}
        added={62}
        removed={4}
        live="updating as Build works"
        action={<a href="#changes">See in Changes</a>}
      >
        <p>The files</p>
      </ChangesSection>,
    );

    await expect
      .element(page.getByRole('region', {name: 'Changes'}))
      .toHaveTextContent(
        'Changes3 files · +62 −4updating as Build worksSee in ChangesThe files',
      );
  });

  it('says nothing is working while nothing is', async () => {
    await render(
      <ChangesSection files={1} added={1} removed={0}>
        <p>The files</p>
      </ChangesSection>,
    );

    await expect
      .element(page.getByRole('region', {name: 'Changes'}))
      .toHaveTextContent('Changes1 file · +1 −0The files');
  });
});
