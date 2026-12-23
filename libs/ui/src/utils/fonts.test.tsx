import {describe, expect, it} from 'vite-plus/test';
import {isInstalled, quoted} from './fonts';

describe('isInstalled', () => {
  it('finds a font the page can draw in, and not one it can’t', async () => {
    // Any font there is counts: Inter comes with the page.
    await document.fonts.load('72px Inter');

    expect(isInstalled('Inter')).toBe(true);
    expect(isInstalled('No Such Font')).toBe(false);
  });

  it('always has the ones that ship with tukod', () => {
    expect(isInstalled('Iosevka')).toBe(true);
    expect(isInstalled('jetbrains mono')).toBe(true);
  });
});

describe('quoted', () => {
  it('keeps a name from ending its own quotes', () => {
    expect(quoted('Fira Code')).toBe('"Fira Code"');
    expect(quoted('a"b\\')).toBe('"a\\"b\\\\"');
  });
});
