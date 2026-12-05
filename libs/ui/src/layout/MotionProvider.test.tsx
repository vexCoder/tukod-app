import {MotionConfigContext} from 'motion/react';
import {useContext} from 'react';
import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {MotionProvider} from './MotionProvider';

/** Shows the motion settings that reach it. */
function Settings() {
  const config = useContext(MotionConfigContext);
  return <pre data-testid="config">{JSON.stringify(config)}</pre>;
}

const settings = () =>
  JSON.parse(page.getByTestId('config').element().textContent!) as {
    reducedMotion: string;
    transition: {duration: number; ease: number[]};
  };

describe('MotionProvider', () => {
  it('gives everything under it the design’s glide, and keeps the person’s reduced-motion setting', async () => {
    await render(
      <MotionProvider>
        <Settings />
      </MotionProvider>,
    );

    // The design's motion/base and ease/out.
    expect(settings().transition).toEqual({
      duration: 0.18,
      ease: [0.2, 0.8, 0.2, 1],
    });
    expect(settings().reducedMotion).toBe('user');
  });

  it('keeps still always when reduced motion is on, and moves always when it is off', async () => {
    const shown = await render(
      <MotionProvider reduceMotion>
        <Settings />
      </MotionProvider>,
    );
    expect(settings().reducedMotion).toBe('always');

    await shown.rerender(
      <MotionProvider reduceMotion={false}>
        <Settings />
      </MotionProvider>,
    );
    expect(settings().reducedMotion).toBe('never');

    await shown.rerender(
      <MotionProvider reduceMotion={null}>
        <Settings />
      </MotionProvider>,
    );
    expect(settings().reducedMotion).toBe('user');
  });
});
