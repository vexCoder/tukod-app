import {expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {NewAbove} from './NewAbove';

it('says how much is new, and goes up to it', async () => {
  const onClick = vi.fn<() => void>();
  await render(<NewAbove count={2} onClick={onClick} />);

  await page.getByRole('button', {name: '2 new'}).click();

  expect(onClick).toHaveBeenCalledTimes(1);
});
