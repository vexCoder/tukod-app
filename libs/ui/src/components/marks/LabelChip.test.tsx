import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {LabelChip} from './LabelChip';

const CHIP = '#1e1f23';

const EDGE = '#1e1f23';

describe('LabelChip', () => {
  it('shows its name and count, filled', async () => {
    await render(<LabelChip name="api" count={2} />);

    const label = page.getByText('api2');
    await expect.element(label).toBeInTheDocument();
    expect(styleOf(label.element()).backgroundColor).toBe(rgb(CHIP));
    expect(page.getByRole('button').elements()).toEqual([]);
  });

  it('is outlined, not filled, when quiet', async () => {
    await render(<LabelChip name="api" quiet />);

    const style = styleOf(page.getByText('api').element());
    expect(style.backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(style.borderTopColor).toBe(rgb(EDGE));
    expect(style.borderTopWidth).toBe('1px');
  });

  it('takes itself off with its ×, named for the label', async () => {
    const onRemove = vi.fn<() => void>();
    await render(<LabelChip name="db" onRemove={onRemove} />);

    await page.getByRole('button', {name: 'Remove db'}).click();

    expect(onRemove).toHaveBeenCalledOnce();
  });
});
