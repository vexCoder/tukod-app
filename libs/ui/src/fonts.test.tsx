import {describe, expect, it} from 'vite-plus/test';
import {render} from 'vitest-browser-react';
import {styleOf} from './test-utils';

/** The files the page itself brings for a font, and whether they loaded: none for one only installed on the computer. */
async function shipped(font: string): Promise<string[]> {
  const faces = await document.fonts.load(font, 'Tukod');
  return faces.map(face => `${face.family} ${face.weight} ${face.status}`);
}

describe('fonts', () => {
  it('ship with the components: Inter and Iosevka, in the two weights used', async () => {
    expect(await shipped('400 13px Inter')).toEqual(['Inter 400 loaded']);
    expect(await shipped('600 13px Inter')).toEqual(['Inter 600 loaded']);
    expect(await shipped('italic 400 13px Inter')).toEqual([
      'Inter 400 loaded',
    ]);
    expect(await shipped('400 12px Iosevka')).toEqual(['Iosevka 400 loaded']);
    expect(await shipped('600 12px Iosevka')).toEqual(['Iosevka 600 loaded']);
  });

  it('are what the interface and code are set in', async () => {
    await render(
      <>
        <p className="font-sans">Tukod</p>
        <p className="font-mono">W1</p>
      </>,
    );

    const [text, code] = [...document.querySelectorAll('p')];
    expect(styleOf(text!).fontFamily).toMatch(/^"?Inter"?,/);
    expect(styleOf(code!).fontFamily).toMatch(/^"?Iosevka"?,/);
  });
});
