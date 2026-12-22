import {StrictMode} from 'react';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from 'vite-plus/test';
import {render} from 'vitest-browser-react';
import {styleOf} from '../test-utils';
import ParticleRays, {type ParticleRaysProps} from './ParticleRays';

const html = document.documentElement;
/** Dark's text, and Wove's. */
const PALE = '#e6e6e8';
const INK = '#17150f';

/** The dust is drawn once a frame, so its calls count the frames. */
let dust: MockInstance<WebGL2RenderingContext['drawArraysInstanced']>;

beforeEach(() => {
  dust = vi.spyOn(WebGL2RenderingContext.prototype, 'drawArraysInstanced');
  // Moving, whatever the machine's own setting.
  html.dataset['motion'] = 'full';
});

afterEach(() => {
  vi.restoreAllMocks();
  delete html.dataset['motion'];
});

const canvas = () =>
  document.querySelector<HTMLCanvasElement>('canvas[data-particle-rays]')!;
const state = () => canvas().dataset['particleRays'];
const frames = () => dust.mock.calls.length;

/** Rays over a small page, with little dust, for a machine with no GPU. */
function Page(props: Partial<ParticleRaysProps>) {
  return (
    <div className="relative h-200 w-300">
      <ParticleRays color={PALE} particleCount={300} {...props} />
    </div>
  );
}

const nextFrame = () =>
  new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

/** Lets enough frames pass for it to have drawn again, if it were going to. */
async function someFrames(): Promise<void> {
  for (let n = 0; n < 6; n += 1) await nextFrame();
}

/** The canvas's pixels as just drawn, each as red, green, blue and alpha. */
async function pixels(): Promise<number[][]> {
  // After its own drawing in the same frame, before the browser clears it.
  await nextFrame();
  const {width, height} = canvas();
  const copy = new OffscreenCanvas(width, height).getContext('2d')!;
  copy.drawImage(canvas(), 0, 0);
  const {data} = copy.getImageData(0, 0, width, height);
  return Array.from({length: width * height}, (_, i) =>
    Array.from(data.subarray(i * 4, i * 4 + 4)),
  );
}

/** Says the window is hidden, or shown again, as minimising it does. */
function setHidden(hidden: boolean): void {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('ParticleRays', () => {
  it('runs behind what is over it, unseen by assistive tech, with the dust asked for', async () => {
    await render(<Page particleCount={650} />);

    await expect.poll(state).toBe('running');
    expect(canvas().getAttribute('aria-hidden')).toBe('true');
    expect(styleOf(canvas()).pointerEvents).toBe('none');
    await expect.poll(frames).toBeGreaterThan(3);
    expect(dust.mock.lastCall).toEqual([
      WebGL2RenderingContext.TRIANGLE_STRIP,
      0,
      4,
      650,
    ]);
  });

  it('lights a dark page in the grey it is given, with no colour of its own', async () => {
    await render(<Page intro={false} color="#c8c8c8" />);
    await expect.poll(frames).toBeGreaterThan(1);

    const lit = (await pixels()).filter(([, , , a = 0]) => a > 60);

    expect(lit.length).toBeGreaterThan(300);
    expect(lit.filter(([r, g, b]) => r !== g || g !== b)).toEqual([]);
  });

  it('shades a light page in its ink', async () => {
    await render(<Page intro={false} lightMode color={INK} />);
    await expect.poll(frames).toBeGreaterThan(1);

    const shaded = (await pixels()).filter(([, , , a = 0]) => a > 60);

    expect(shaded.length).toBeGreaterThan(300);
    const dark = shaded.filter(([r = 0]) => r < 80);
    expect(dark.length).toBeGreaterThan(shaded.length / 2);
  });

  it('holds still once drawn with reduced motion, following the setting as it changes', async () => {
    html.dataset['motion'] = 'reduce';
    await render(<Page />);

    await expect.poll(state).toBe('still');
    await expect.poll(frames).toBeGreaterThan(0);
    await someFrames();
    const held = frames();
    await someFrames();
    expect(frames()).toBe(held);

    html.dataset['motion'] = 'full';
    await expect.poll(state).toBe('running');
    await expect.poll(frames).toBeGreaterThan(held + 3);

    html.dataset['motion'] = 'reduce';
    await expect.poll(state).toBe('still');
    await someFrames();
    const heldAgain = frames();
    await someFrames();
    expect(frames()).toBe(heldAgain);
  });

  it('draws a change of colour while it holds still', async () => {
    html.dataset['motion'] = 'reduce';
    const screen = await render(<Page />);
    await expect.poll(frames).toBeGreaterThan(0);
    await someFrames();
    const held = frames();

    await screen.rerender(<Page color={INK} lightMode />);

    await expect.poll(frames).toBe(held + 1);
  });

  it('pauses while the window is hidden, and goes on once it shows', async () => {
    await render(<Page />);
    await expect.poll(frames).toBeGreaterThan(1);

    setHidden(true);
    const paused = frames();
    await someFrames();
    expect(frames()).toBe(paused);

    setHidden(false);
    await expect.poll(frames).toBeGreaterThan(paused + 3);
  });

  it('stops drawing and frees its WebGL context when it goes', async () => {
    const screen = await render(<Page />);
    await expect.poll(frames).toBeGreaterThan(1);
    const gl = canvas().getContext('webgl2')!;
    expect(gl.isContextLost()).toBe(false);

    await screen.unmount();

    await expect.poll(() => gl.isContextLost()).toBe(true);
    const drawn = frames();
    await someFrames();
    expect(frames()).toBe(drawn);
  });

  it('runs in strict mode, which starts it twice on one canvas', async () => {
    await render(
      <StrictMode>
        <Page />
      </StrictMode>,
    );

    await expect.poll(state).toBe('running');
    await expect.poll(frames).toBeGreaterThan(3);
    expect(canvas().getContext('webgl2')!.isContextLost()).toBe(false);
  });

  it('starts over when the GPU gives a lost context back', async () => {
    await render(<Page />);
    await expect.poll(frames).toBeGreaterThan(1);
    const gpu = canvas()
      .getContext('webgl2')!
      .getExtension('WEBGL_lose_context')!;

    gpu.loseContext();
    await someFrames();
    const lost = frames();
    await someFrames();
    expect(frames()).toBe(lost);

    gpu.restoreContext();
    await expect.poll(frames).toBeGreaterThan(lost + 3);
    expect(state()).toBe('running');
  });
});
