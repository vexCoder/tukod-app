import {X} from 'lucide-react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {IconButton} from './IconButton';

const MUTED = '#8a8b91';
const FG_SOFT = '#c6c7cc';

describe('IconButton', () => {
  it('is named by what it does, and does it when pressed', async () => {
    const onClick = vi.fn<() => void>();
    await render(<IconButton icon={X} label="Remove docs" onClick={onClick} />);

    await page.getByRole('button', {name: 'Remove docs'}).click();

    expect(onClick).toHaveBeenCalledOnce();
  });

  it('is muted, and brightens while hovered', async () => {
    await render(<IconButton icon={X} label="Remove docs" />);
    const button = page.getByRole('button', {name: 'Remove docs'});

    expect(styleOf(button.element()).color).toBe(rgb(MUTED));
    await button.hover();
    await expect.poll(() => styleOf(button.element()).color).toBe(rgb(FG_SOFT));
  });

  it('does nothing while disabled', async () => {
    const onClick = vi.fn<() => void>();
    await render(
      <IconButton icon={X} label="Remove docs" onClick={onClick} disabled />,
    );

    await page.getByRole('button', {name: 'Remove docs'}).click({force: true});

    expect(onClick).not.toHaveBeenCalled();
  });
});
