import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {styleOf} from '../../test-utils';
import {WhereTag} from './WhereTag';

describe('WhereTag', () => {
  it('says where the person was', async () => {
    await render(<WhereTag on="TUK-12" place="Board" />);

    await expect
      .element(page.getByText('on TUK-12 · Board'))
      .toBeInTheDocument();
  });

  it('shows a key in mono, and drops itself with its ×', async () => {
    const onRemove = vi.fn<() => void>();
    await render(
      <WhereTag
        on="rule.never-call-xero"
        code
        place="Overview"
        onRemove={onRemove}
      />,
    );

    const key = page.getByText('rule.never-call-xero', {exact: true});
    expect(styleOf(key.element()).fontFamily).toContain('Iosevka');
    await page.getByRole('button', {name: "Don't say where you are"}).click();
    expect(onRemove).toHaveBeenCalledOnce();
  });
});
