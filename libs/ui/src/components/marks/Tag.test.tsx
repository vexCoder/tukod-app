import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {Tag} from './Tag';

const CHIP = '#1e1f23';

const EDGE = '#1e1f23';

describe('Tag', () => {
  it('shows its name and count, filled', async () => {
    await render(<Tag name="api" count={2} />);

    const tag = page.getByText('api2');
    await expect.element(tag).toBeInTheDocument();
    expect(styleOf(tag.element()).backgroundColor).toBe(rgb(CHIP));
    expect(page.getByRole('button').elements()).toEqual([]);
  });

  it('is outlined, not filled, when quiet', async () => {
    await render(<Tag name="api" quiet />);

    const style = styleOf(page.getByText('api').element());
    expect(style.backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(style.borderTopColor).toBe(rgb(EDGE));
    expect(style.borderTopWidth).toBe('1px');
  });

  it('takes itself off with its ×, named for the tag', async () => {
    const onRemove = vi.fn<() => void>();
    await render(<Tag name="db" onRemove={onRemove} />);

    await page.getByRole('button', {name: 'Remove db'}).click();

    expect(onRemove).toHaveBeenCalledOnce();
  });
});
