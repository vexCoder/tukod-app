import {useState} from 'react';
import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import DecryptedText, {scrambled} from './DecryptedText';

describe('scrambled', () => {
  it('keeps the settled letters and the spaces, and scrambles the rest', () => {
    // The random pick is always the first letter, a.
    expect(scrambled('It is production', 4, () => 0)).toBe('It ia aaaaaaaaaa');
    expect(scrambled('It is', 5, () => 0)).toBe('It is');
  });
});

describe('DecryptedText', () => {
  function Changing() {
    const [text, setText] = useState('It is staging');
    return (
      <div>
        <button type="button" onClick={() => setText('It is production now')}>
          Change
        </button>
        <DecryptedText text={text} />
      </div>
    );
  }

  it('shows its first words at once', async () => {
    await render(<Changing />);

    const shown = page.getByText('It is staging');
    await expect.element(shown).toBeVisible();
    expect(shown.element().hasAttribute('data-decrypting')).toBe(false);
  });

  it('plays new words in through scrambled letters, then settles on them', async () => {
    await render(<Changing />);
    const shown = () =>
      page.getByRole('button', {name: 'Change'}).element().nextElementSibling!;

    await page.getByRole('button', {name: 'Change'}).click();

    expect(shown().hasAttribute('data-decrypting')).toBe(true);
    expect(shown().textContent).not.toBe('It is production now');
    expect(shown().textContent).toHaveLength('It is production now'.length);
    await expect.poll(() => shown().textContent).toBe('It is production now');
    expect(shown().hasAttribute('data-decrypting')).toBe(false);
  });
});
