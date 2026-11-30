import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {styleOf} from '../../test-utils';
import {Key} from './Key';

describe('Key', () => {
  it('shows the key in mono', async () => {
    await render(<Key>Esc</Key>);

    const key = page.getByText('Esc');
    expect(key.element().tagName).toBe('KBD');
    expect(styleOf(key.element()).fontFamily).toContain('Iosevka');
  });
});
