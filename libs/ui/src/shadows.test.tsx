import {afterEach, describe, expect, it} from 'vite-plus/test';
import {render} from 'vitest-browser-react';
import {styleOf} from './test-utils';

afterEach(() => {
  delete document.documentElement.dataset['theme'];
});

describe('shadows', () => {
  it('are the theme’s own: black in Dark, brown and soft in Wove', async () => {
    await render(<p className="shadow-menu">Menu</p>);
    const shadow = () => styleOf(document.querySelector('p')!).boxShadow;
    expect(shadow()).toContain('rgba(0, 0, 0, 0.6) 0px 10px 28px');

    document.documentElement.dataset['theme'] = 'wove';

    expect(shadow()).toContain('rgba(40, 35, 20, 0.1) 0px 10px 28px');
  });
});
