import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {FactTag} from './FactTag';

const EDGE = '#1e1f23';
const MUTED = '#8a8b91';

describe('FactTag', () => {
  it('shows the fact’s key in mono, muted, on a thin edge', async () => {
    await render(<FactTag factKey="rule.no-xero" />);

    const key = page.getByText('rule.no-xero').element();
    expect(styleOf(key).fontFamily).toMatch(/Iosevka/);
    const tag = key.parentElement!;
    expect(styleOf(tag).color).toBe(rgb(MUTED));
    expect(styleOf(tag).borderTopColor).toBe(rgb(EDGE));
    expect(styleOf(tag).borderTopWidth).toBe('1px');
    expect(tag.querySelector('svg')!.getAttribute('width')).toBe('12');
  });

  it('drops the fact with its ×, and has none without a way to drop it', async () => {
    const onRemove = vi.fn<() => void>();
    await render(
      <div>
        <FactTag factKey="rule.no-xero" onRemove={onRemove} />
        <FactTag factKey="glance.language" />
      </div>,
    );

    await page.getByRole('button', {name: "Don't ask about it"}).click();

    expect(onRemove).toHaveBeenCalledOnce();
    expect(
      page.getByRole('button', {name: "Don't ask about it"}).elements(),
    ).toHaveLength(1);
  });
});
