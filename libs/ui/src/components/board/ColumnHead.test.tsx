import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {ColumnHead} from './ColumnHead';

describe('ColumnHead', () => {
  it('says its name and how many it holds, with no icon', async () => {
    await render(<ColumnHead name="Done" color="green" count={3} />);

    const head = page.getByRole('heading', {name: 'Done, 3'});
    await expect.element(head).toBeVisible();
    expect(head.element().getAttribute('aria-label')).toBe('Done, 3');
    expect(head.element().querySelector('svg')).toBeNull();
  });
});
