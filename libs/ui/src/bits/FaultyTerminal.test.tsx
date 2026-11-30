import {describe, expect, it} from 'vite-plus/test';
import {render} from 'vitest-browser-react';
import {styleOf} from '../test-utils';
import FaultyTerminal from './FaultyTerminal';

describe('FaultyTerminal', () => {
  it('runs its screen behind what is over it, unseen by assistive tech', async () => {
    const shown = await render(
      <div className="relative h-300 w-500">
        <FaultyTerminal />
      </div>,
    );
    const canvas = document.querySelector('canvas[data-faulty-terminal]')!;

    await expect
      .poll(() => canvas.getAttribute('data-faulty-terminal'))
      .toBe('running');
    expect(canvas.getAttribute('aria-hidden')).toBe('true');
    expect(styleOf(canvas).pointerEvents).toBe('none');
    await shown.unmount();
  });
});
