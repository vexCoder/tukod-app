import {render} from 'vitest-browser-react';
import {expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {AddCard} from './AddCard';

it('adds a task from under its column', async () => {
  const onClick = vi.fn<() => void>();
  await render(<AddCard onClick={onClick} />);

  await page.getByRole('button', {name: 'New task'}).click();

  expect(onClick).toHaveBeenCalledOnce();
});
