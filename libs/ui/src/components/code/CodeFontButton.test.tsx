import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import type {CodeFont} from './CodeFont';
import {CodeFontButton} from './CodeFontButton';

const DEFAULT: CodeFont = {family: 'Iosevka', size: 14, weight: 'medium'};

/** The button, keeping diffs' own font as the app does. */
async function openButton(first: CodeFont | null = null) {
  const onFontChange = vi.fn<(font: CodeFont) => void>();
  const onUseDefault = vi.fn<() => void>();
  function Kept() {
    const [own, setOwn] = useState(first);
    return (
      <CodeFontButton
        font={own ?? DEFAULT}
        own={own !== null}
        onFontChange={font => {
          setOwn(font);
          onFontChange(font);
        }}
        onUseDefault={() => {
          setOwn(null);
          onUseDefault();
        }}
      />
    );
  }
  await render(<Kept />);
  await button().click();
  await expect.element(size()).toBeVisible();
  return {onFontChange, onUseDefault};
}

const button = () => page.getByRole('button', {name: 'Code font'});
const font = () => page.getByRole('combobox', {name: 'Font'});
const size = () => page.getByRole('group', {name: 'Size'});
const weight = (name: string) => page.getByRole('radio', {name});
const useDefault = () => page.getByRole('button', {name: 'Use default'});

describe('CodeFontButton', () => {
  it('says what it is on hover, and what diffs are drawn in once open', async () => {
    await openButton();

    await expect.element(button()).toHaveAttribute('title', 'Code font');
    await expect.element(font()).toHaveTextContent('Iosevka');
    await expect.element(size()).toHaveTextContent('14');
    await expect.element(weight('Medium')).toBeChecked();
    await expect.element(page.getByText('For every diff')).toBeVisible();
    await expect.element(useDefault()).toBeDisabled();
  });

  it('changes one at a time, keeping the others, and goes back to the default', async () => {
    const {onFontChange, onUseDefault} = await openButton();

    await font().click();
    await page.getByRole('option', {name: 'JetBrains Mono'}).click();
    await size().getByRole('button', {name: 'Smaller'}).click();
    await weight('Bold').click();

    expect(onFontChange.mock.calls.map(([f]) => f)).toEqual([
      {family: 'JetBrains Mono', size: 14, weight: 'medium'},
      {family: 'JetBrains Mono', size: 13, weight: 'medium'},
      {family: 'JetBrains Mono', size: 13, weight: 'bold'},
    ]);
    await useDefault().click();
    expect(onUseDefault).toHaveBeenCalledOnce();
    await expect.element(font()).toHaveTextContent('Iosevka');
  });

  it('takes another font by its name, saying when it isn’t installed', async () => {
    const {onFontChange} = await openButton();

    await font().click();
    await page.getByRole('option', {name: 'Another one…'}).click();
    const name = page.getByRole('textbox', {name: 'Font'});
    await expect.element(name).toHaveFocus();
    await userEvent.keyboard('No Such Font{Enter}');

    expect(onFontChange).toHaveBeenCalledExactlyOnceWith({
      ...DEFAULT,
      family: 'No Such Font',
    });
    await expect.element(font()).toHaveTextContent('No Such Font');
    const missing = page.getByText(
      'No Such Font isn’t installed, so Iosevka shows',
    );
    await expect.element(missing).toBeVisible();
    expect(styleOf(missing.element().querySelector('svg')!).color).toBe(
      rgb('#e5734f'),
    );
  });

  it('keeps the font there was when naming another is left with Esc', async () => {
    const {onFontChange} = await openButton();

    await font().click();
    await page.getByRole('option', {name: 'Another one…'}).click();
    await expect
      .element(page.getByRole('textbox', {name: 'Font'}))
      .toHaveFocus();
    await userEvent.keyboard('Fira{Escape}');

    await expect.element(font()).toHaveTextContent('Iosevka');
    expect(onFontChange).not.toHaveBeenCalled();
  });
});
