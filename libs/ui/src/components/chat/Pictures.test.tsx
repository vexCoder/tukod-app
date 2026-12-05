import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {Pictures} from './Pictures';

/** A one-pixel PNG. */
const DOT =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

describe('Pictures', () => {
  it('shows each picture sent, numbered, and opens one full size', async () => {
    await render(<Pictures sources={[DOT, DOT]} />);

    const list = page.getByRole('list', {name: 'Pictures'});
    await expect
      .element(list.getByRole('img', {name: 'Picture 1'}))
      .toBeVisible();
    await expect
      .element(list.getByRole('img', {name: 'Picture 2'}))
      .toBeVisible();
    await list.getByRole('button', {name: 'Open picture 2'}).click();
    const shown = page.getByRole('dialog', {name: 'Picture 2'});
    await expect.element(shown.getByRole('img')).toBeVisible();
    await shown.getByRole('button', {name: 'Close'}).click();
    await expect.element(shown).not.toBeInTheDocument();
  });

  it('shows nothing when there are none', async () => {
    const {container} = await render(<Pictures sources={[]} />);
    expect(container.innerHTML).toBe('');
  });
});
