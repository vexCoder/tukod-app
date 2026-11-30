import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {styleOf} from '../../test-utils';
import {BackButton, PageTitle, WindowBar} from './WindowBar';

describe('WindowBar', () => {
  it('holds what is at its start and its cells, its empty parts dragging the window', async () => {
    await render(
      <WindowBar cells={<button type="button">Close</button>}>
        <PageTitle title="Tasks" count={12} />
      </WindowBar>,
    );

    await expect
      .element(page.getByRole('heading', {level: 1, name: 'Tasks'}))
      .toBeVisible();
    await expect.element(page.getByText('12')).toBeVisible();
    const close = page.getByRole('button', {name: 'Close'}).element();
    const bar = page.getByRole('banner').element();
    const region = (el: Element) =>
      styleOf(el).getPropertyValue('-webkit-app-region') ||
      styleOf(el).getPropertyValue('app-region');
    expect(region(bar)).toBe('drag');
    expect(region(close.parentElement as Element)).toBe('no-drag');
  });

  it('goes back from a full page, named by where it goes', async () => {
    const onClick = vi.fn<() => void>();
    await render(
      <WindowBar cells={null}>
        <BackButton to="Board" onClick={onClick} />
      </WindowBar>,
    );

    await page.getByRole('button', {name: 'Back to Board'}).click();

    expect(onClick).toHaveBeenCalledOnce();
  });
});
