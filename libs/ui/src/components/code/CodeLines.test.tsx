import {describe, expect, it} from 'vite-plus/test';
import {render} from 'vitest-browser-react';
import {styleOf} from '../../test-utils';
import {CodeLines} from './CodeLines';

const roles = (container: Element) =>
  [...container.querySelectorAll('[data-role]')].map(
    s => `${s.getAttribute('data-role')}:${s.textContent}`,
  );

describe('CodeLines', () => {
  it('colours code in a language it knows, and leaves the rest plain', async () => {
    const {container, rerender} = await render(
      <CodeLines code={'const a = 1;\n\n// b'} language="ts" />,
    );

    await expect
      .poll(() => roles(container))
      .toEqual(['key:const', 'comment:// b']);
    await rerender(<CodeLines code="const a = 1;" language="klingon" />);
    await expect.poll(() => roles(container)).toEqual([]);
    expect(container.textContent).toBe('const a = 1;');
  });

  it('keeps the colours of the lines that stay while more comes', async () => {
    const {container, rerender} = await render(
      <CodeLines code="const a = 1;" language="ts" />,
    );
    await expect.poll(() => roles(container)).toEqual(['key:const']);

    await rerender(<CodeLines code={'const a = 1;\nlet b;'} language="ts" />);

    expect(roles(container)).toEqual(['key:const']);
    await expect.poll(() => roles(container)).toEqual(['key:const', 'key:let']);
  });

  it('is in the code font, 14 and medium, until the page says otherwise, whatever the text size', async () => {
    const root = document.documentElement;
    const {container} = await render(<CodeLines code="a" />);
    const pre = container.querySelector('pre')!;
    const font = () => [
      styleOf(pre).fontFamily.split(',')[0],
      styleOf(pre).fontSize,
      styleOf(pre).fontWeight,
      styleOf(pre).lineHeight,
    ];
    expect(font()).toEqual(['Iosevka', '14px', '500', '22px']);

    root.setAttribute('data-text-size', 'large');
    expect(font()).toEqual(['Iosevka', '14px', '500', '22px']);
    root.style.setProperty('--code-font', '"JetBrains Mono"');
    root.style.setProperty('--code-size', '12px');
    root.style.setProperty('--code-weight', '700');

    expect(font()).toEqual(['"JetBrains Mono"', '12px', '700', '19px']);
    root.removeAttribute('style');
    root.removeAttribute('data-text-size');
  });
});
