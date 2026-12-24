import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {Files} from './Files';

describe('Files', () => {
  it('shows each file sent, by name, size and kind, and opens the one clicked', async () => {
    const onOpen = vi.fn<(id: string) => void>();
    await render(
      <Files
        files={[
          {id: 'a', name: 'plan.pdf', size: '1.2 MB', kind: 'pdf'},
          {id: 'b', name: 'LICENSE', size: '900 B'},
        ]}
        onOpen={onOpen}
      />,
    );

    const items = page.getByRole('list', {name: 'Files'}).getByRole('listitem');
    await expect
      .element(items.nth(0))
      .toHaveTextContent('plan.pdf1.2 MB · pdf');
    await expect.element(items.nth(1)).toHaveTextContent('LICENSE900 B');
    await page
      .getByRole('button', {name: 'Show LICENSE in its folder'})
      .click();

    expect(onOpen.mock.calls).toEqual([['b']]);
  });

  it('shows nothing when there are none', async () => {
    const {container} = await render(<Files files={[]} onOpen={() => {}} />);
    expect(container.innerHTML).toBe('');
  });
});
