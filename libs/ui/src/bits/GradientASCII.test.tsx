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
import GradientASCII, {type GradientASCIIProps} from './GradientASCII';

const html = document.documentElement;
const GREYS = ['#5a5a5a', '#e6e6e6', '#c6c6c6', '#8a8a8a'] as const;
const INKS = ['#5b584f', '#f3f0e9', '#c6bfb1', '#8f8a7e'] as const;

/** A frame draws five times: the glow, the letters' halo, its two blurs, the page. */
let draws: MockInstance<WebGL2RenderingContext['drawArrays']>;

beforeEach(() => {
  draws = vi.spyOn(WebGL2RenderingContext.prototype, 'drawArrays');
  // Moving, whatever the machine's own setting.
  html.dataset['motion'] = 'full';
});

afterEach(() => {
  vi.restoreAllMocks();
  delete html.dataset['motion'];
});

const canvas = () =>
  document.querySelector<HTMLCanvasElement>('canvas[data-gradient-ascii]')!;
const state = () => canvas().dataset['gradientAscii'];
const frames = () => draws.mock.calls.length / 5;

/** Letters over a small page, for a machine with no GPU. */
function Page(props: Partial<GradientASCIIProps>) {
  return (
    <div className="relative h-200 w-300">
      <GradientASCII colors={GREYS} {...props} />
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

describe('GradientASCII', () => {
  it('runs behind what is over it, unseen by assistive tech', async () => {
    await render(<Page />);

    await expect.poll(state).toBe('running');
    expect(canvas().getAttribute('aria-hidden')).toBe('true');
    expect(styleOf(canvas()).pointerEvents).toBe('none');
    await expect.poll(frames).toBeGreaterThan(3);
  });

  it('glows over a dark horizon in the greys it is given, with no colour of its own', async () => {
    await render(<Page intro={false} />);
    await expect.poll(frames).toBeGreaterThan(1);

    const all = await pixels();

    const {width} = canvas();
    const top = all.slice(0, width * 20);
    const bottom = all.slice(-width * 20);
    expect(top.filter(([, , , a = 0]) => a > 200).length).toBe(top.length);
    expect(bottom.filter(([, , , a = 0]) => a > 40)).toEqual([]);
    // A grey is off by a step at most, from blending and rounding.
    const tinted = all.filter(
      ([r = 0, g = 0, b = 0]) => Math.max(r, g, b) - Math.min(r, g, b) > 2,
    );
    expect(tinted).toEqual([]);
  });

  it('sets letters in the glow, as many as asked for', async () => {
    const alone = {intro: false, gradientOpacity: 0, glow: 0, grain: 0};
    const screen = await render(<Page {...alone} density={1} />);
    await expect.poll(frames).toBeGreaterThan(1);
    const inked = async () =>
      (await pixels()).filter(([, , , a = 0]) => a > 30).length;

    const full = await inked();
    expect(full).toBeGreaterThan(1000);
    // Letters, not whole cells: most of the page is bare.
    expect(full).toBeLessThan((300 * 200) / 3);

    await screen.rerender(<Page {...alone} density={0} />);
    await someFrames();
    expect(await inked()).toBe(0);
  });

  it('inks the letters on a light page: each darkens its glow, and none lights it', async () => {
    const light = {
      intro: false,
      lightMode: true,
      colors: INKS,
      speed: 0,
      flicker: 0,
      grain: 0,
      glow: 0,
    };
    const screen = await render(<Page {...light} glyphOpacity={0} />);
    await expect.poll(frames).toBeGreaterThan(1);
    /** Each pixel's red as it shows on white paper. */
    const onPaper = async () =>
      (await pixels()).map(([r = 0, , , a = 0]) => (r * a) / 255 + 255 - a);
    const bare = await onPaper();

    await screen.rerender(<Page {...light} glyphOpacity={1} />);
    await someFrames();

    const change = (await onPaper()).map((r, i) => r - bare[i]!);
    expect(change.filter(by => by < -12).length).toBeGreaterThan(1000);
    expect(change.filter(by => by > 2)).toEqual([]);
  });

  it('scrambles the letters by the pointer, and in a wave around a press', async () => {
    // Nothing changes by itself.
    await render(
      <Page intro={false} speed={0} flicker={0} grain={0} glow={0} />,
    );
    await expect.poll(frames).toBeGreaterThan(1);
    const {left, top} = canvas().getBoundingClientRect();
    const at = (type: string, x: number, y: number) =>
      window.dispatchEvent(
        new PointerEvent(type, {clientX: left + x, clientY: top + y}),
      );
    // What each adds to the page: a faint pixel's own colour is noise.
    const before = (await pixels()).map(([r = 0, , , a = 0]) => (r * a) / 255);
    /** Pixels now plainly unlike before, in the left and the right half. */
    const changed = async () => {
      const {width} = canvas();
      const sides = [0, 0];
      (await pixels()).forEach(([r = 0, , , a = 0], i) => {
        if (Math.abs((r * a) / 255 - before[i]!) > 12) {
          sides[i % width < width / 2 ? 0 : 1]! += 1;
        }
      });
      return sides as [number, number];
    };
    expect(await changed()).toEqual([0, 0]);

    at('pointermove', 60, 40);
    await nextFrame();
    const [near, far] = await changed();
    expect(near).toBeGreaterThan(20);
    expect(far).toBe(0);

    // The trail goes, and the letters are as they were.
    await expect.poll(changed, {timeout: 3000}).toEqual([0, 0]);

    // A press on the left spreads over to the right.
    at('pointerdown', 60, 40);
    await expect
      .poll(async () => (await changed())[1], {interval: 20, timeout: 3000})
      .toBeGreaterThan(20);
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

    await screen.rerender(<Page colors={INKS} lightMode />);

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
