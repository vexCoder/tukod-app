import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {Files, type ShownFile, WaitingFiles} from './Files';

/** A one-pixel PNG. */
const DOT =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const many: ShownFile[] = Array.from({length: 9}, (_, n) => ({
  id: `f${n}`,
  name: `${n}.csv`,
  kind: 'csv',
}));

const row = () => page.getByRole('list', {name: 'Files'});

describe('Files', () => {
  it('shows a picture as it looks and any other file as its kind, each named only under the pointer', async () => {
    await render(
      <Files
        files={[
          {id: 'a', name: 'login.png', kind: 'png', preview: DOT},
          {id: 'b', name: 'plan v2.pdf', kind: 'pdf'},
          {id: 'c', name: 'LICENSE'},
        ]}
      />,
    );

    await expect
      .element(row().getByRole('img', {name: 'login.png'}))
      .toBeVisible();
    expect(
      row()
        .getByRole('button')
        .elements()
        .map(e => e.textContent),
    ).toEqual(['', 'pdf', '']);
    expect(page.getByRole('tooltip').elements()).toEqual([]);

    await page
      .getByRole('button', {name: 'Show plan v2.pdf in its folder'})
      .hover();
    await expect
      .element(page.getByRole('tooltip'))
      .toHaveTextContent('plan v2.pdf');
  });

  it('opens a picture full size, and asks for any other file to be shown in its folder', async () => {
    const onOpen = vi.fn<(id: string) => void>();
    await render(
      <Files
        files={[
          {id: 'a', name: 'login.png', preview: DOT},
          {id: 'b', name: 'plan.pdf', kind: 'pdf'},
        ]}
        onOpen={onOpen}
      />,
    );

    await page
      .getByRole('button', {name: 'Show plan.pdf in its folder'})
      .click();
    expect(onOpen.mock.calls).toEqual([['b']]);

    await page.getByRole('button', {name: 'Open login.png'}).click();
    const shown = page.getByRole('dialog', {name: 'login.png'});
    await expect.element(shown.getByRole('img')).toBeVisible();
    await shown.getByRole('button', {name: 'Close'}).click();
    await expect.element(shown).not.toBeInTheDocument();
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it('stays one row however many there are, moved by the wheel', async () => {
    await render(
      <div style={{width: 300}}>
        <Files files={many} />
      </div>,
    );

    const tops = row()
      .getByRole('listitem')
      .elements()
      .map(e => e.getBoundingClientRect().top);
    expect(new Set(tops).size).toBe(1);
    await userEvent.wheel(row(), {delta: {y: 120}});
    await expect.poll(() => row().element().scrollLeft).toBe(120);
  });

  it('shows nothing when there are none', async () => {
    const {container} = await render(<Files files={[]} />);
    expect(container.innerHTML).toBe('');
  });
});

describe('WaitingFiles', () => {
  it('takes one off, by the pointer or the keyboard, and shows its name', async () => {
    const onRemove = vi.fn<(id: string) => void>();
    await render(<WaitingFiles files={many.slice(0, 2)} onRemove={onRemove} />);

    const remove = page.getByRole('button', {name: 'Remove 1.csv'});
    expect(getComputedStyle(remove.element()).opacity).toBe('0');
    await row().getByRole('listitem').nth(1).hover();
    await expect
      .poll(() => getComputedStyle(remove.element()).opacity)
      .toBe('1');
    await expect.element(page.getByRole('tooltip')).toHaveTextContent('1.csv');
    await remove.click();
    await userEvent.tab({shift: true});
    await expect
      .element(page.getByRole('button', {name: 'Remove 0.csv'}))
      .toHaveFocus();
    await userEvent.keyboard('{Enter}');

    expect(onRemove.mock.calls).toEqual([['f1'], ['f0']]);
  });

  it('brings one just added into view', async () => {
    function Adding() {
      const [count, setCount] = useState(8);
      return (
        <div style={{width: 300}}>
          <button onClick={() => setCount(9)}>Add</button>
          <WaitingFiles files={many.slice(0, count)} />
        </div>
      );
    }
    await render(<Adding />);
    expect(row().element().scrollLeft).toBe(0);

    await page.getByRole('button', {name: 'Add'}).click();

    // Nine tiles of 64 and the 6 between them, past the 300 shown.
    await expect.poll(() => row().element().scrollLeft).toBe(324);
  });
});
