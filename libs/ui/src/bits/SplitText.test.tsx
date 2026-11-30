import {describe, expect, it} from 'vite-plus/test';
import {render} from 'vitest-browser-react';
import {styleOf} from '../test-utils';
import SplitText from './SplitText';

describe('SplitText', () => {
  it('brings its words in one after another', async () => {
    await render(<SplitText text="Add your first project" />);

    const words = [...document.querySelectorAll('span.inline-block')];
    expect(words.map(w => w.textContent)).toEqual([
      'Add ',
      'your ',
      'first ',
      'project',
    ]);
    const opacity = (at: number) => Number(styleOf(words[at]!).opacity);
    // The last word is still coming in once the first is in.
    await expect.poll(() => opacity(0)).toBe(1);
    expect(opacity(3)).toBeLessThan(1);
    await expect.poll(() => opacity(3)).toBe(1);
    expect(words.map(w => w.parentElement?.textContent).at(0)).toBe(
      'Add your first project',
    );
  });
});
