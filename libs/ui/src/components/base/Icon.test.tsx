import {Folder} from 'lucide-react';
import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {Icon} from './Icon';

describe('Icon', () => {
  it('draws a Lucide icon square, at its size: square ends, mitred joins, a 1.75 stroke', async () => {
    const {container} = await render(<Icon icon={Folder} size={14} />);
    const svg = container.querySelector('svg');

    expect(svg?.getAttribute('width')).toBe('14');
    expect(svg?.getAttribute('height')).toBe('14');
    expect(svg?.getAttribute('stroke-linecap')).toBe('square');
    expect(svg?.getAttribute('stroke-linejoin')).toBe('miter');
    expect(svg?.getAttribute('stroke-width')).toBe('1.75');
  });

  it('is hidden from assistive tech unless it has a label', async () => {
    const {container} = await render(<Icon icon={Folder} />);

    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe(
      'true',
    );
  });

  it('is an image named by its label when it has one', async () => {
    await render(<Icon icon={Folder} label="Folder" />);

    await expect
      .element(page.getByRole('img', {name: 'Folder'}))
      .toBeInTheDocument();
  });
});
