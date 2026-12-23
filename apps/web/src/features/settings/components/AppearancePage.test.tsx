import {useReducedMotionConfig} from 'motion/react';
import {afterEach, describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {AppearancePage} from './AppearancePage';

/** The Appearance page, once `seed` has set up the backend. */
async function openPage(seed?: (backend: FakeBackend) => void) {
  const mounted = await renderComponent(backend => {
    seed?.(backend);
    return (
      <>
        <AppearancePage />
        <MotionProbe />
      </>
    );
  });
  await expect.element(theme('Dark')).toBeVisible();
  return mounted;
}

/** What everything that animates with motion/react is told about reduced motion. */
function MotionProbe() {
  return (
    <output aria-label="Motion">{String(useReducedMotionConfig())}</output>
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

const root = document.documentElement;
const theme = (name: string) => page.getByRole('radio', {name});
const size = (name: string) => page.getByRole('radio', {name});
const motion = () => page.getByRole('switch', {name: 'Reduce motion'});
const looks = (backend: FakeBackend) =>
  backend.calls.filter(c => c.path === 'settings.updateLook').map(c => c.input);
const role = (name: string) =>
  getComputedStyle(root).getPropertyValue(`--color-${name}`).trim();

describe('AppearancePage', () => {
  it('shows the theme, text size and motion as they are, motion as the system has it', async () => {
    await openPage();

    await expect.element(theme('Dark')).toHaveAttribute('aria-checked', 'true');
    await expect
      .element(theme('Wove'))
      .toHaveAttribute('aria-checked', 'false');
    await expect
      .element(page.getByRole('region', {name: 'Theme'}))
      .toHaveTextContent('ThemeDarkWove');
    await expect.element(size('Normal')).toBeChecked();
    await expect.element(motion()).toHaveAttribute('aria-checked', 'false');
    await expect
      .element(page.getByRole('region', {name: 'Reduce motion'}))
      .toHaveTextContent(
        'Reduce motionOfffades stay; movement and loops stop. Starts as Windows has it',
      );
    await expect
      .element(page.getByRole('region', {name: 'Text size'}))
      .toHaveTextContent(
        'Text sizeSmallNormalLargethe words in tukod, a pixel smaller or larger. Code has its own size',
      );
  });

  it('switches the whole window to Wove at once, cross-fading, with no Save', async () => {
    const fade = vi.spyOn(document, 'startViewTransition');
    const {backend} = await openPage();

    await theme('Wove').click();

    await expect.poll(() => root.dataset['theme']).toBe('wove');
    expect(role('app')).toBe('#f3f0e9');
    await expect.element(theme('Wove')).toHaveAttribute('aria-checked', 'true');
    await expect
      .element(theme('Dark'))
      .toHaveAttribute('aria-checked', 'false');
    expect(fade).toHaveBeenCalledTimes(1);
    expect(looks(backend)).toEqual([{theme: 'wove'}]);
    expect(backend.settings.theme).toBe('wove');

    await theme('Dark').click();

    await expect.poll(() => root.dataset['theme']).toBeUndefined();
    expect(role('app')).toBe('#050505');
  });

  it('switches the theme without a cross-fade while motion is reduced', async () => {
    const fade = vi.spyOn(document, 'startViewTransition');
    await openPage(b => {
      b.settings.reduceMotion = true;
    });
    await expect.poll(() => root.dataset['motion']).toBe('reduce');

    await theme('Wove').click();

    expect(root.dataset['theme']).toBe('wove');
    expect(fade).not.toHaveBeenCalled();
  });

  it('goes back to the theme saved when the change is refused', async () => {
    // The browser makes the change a while after it is asked to fade.
    vi.spyOn(document, 'startViewTransition').mockImplementation(update => {
      const done = new Promise<void>(resolve =>
        setTimeout(() => {
          if (typeof update === 'function') void update();
          resolve();
        }, 50),
      );
      return {
        updateCallbackDone: done,
        ready: done,
        finished: done,
        skipTransition: () => undefined,
      } as unknown as ViewTransition;
    });
    const {backend} = await openPage(b => {
      b.api.settings.updateLook = async () => {
        throw new Error('The settings file is locked.');
      };
    });

    await theme('Wove').click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('The settings file is locked.');
    await new Promise(resolve => setTimeout(resolve, 100));
    await expect.element(theme('Dark')).toHaveAttribute('aria-checked', 'true');
    expect(root.dataset['theme']).toBeUndefined();
    expect(backend.settings.theme).toBeNull();
  });

  it('moves every text size a pixel up or down, at once', async () => {
    const {backend} = await openPage();

    await size('Large').click();
    await expect.poll(() => root.dataset['textSize']).toBe('large');
    expect(getComputedStyle(root).getPropertyValue('--text-body').trim()).toBe(
      '14px',
    );
    await size('Small').click();
    await expect.poll(() => root.dataset['textSize']).toBe('small');
    expect(getComputedStyle(root).getPropertyValue('--text-body').trim()).toBe(
      '12px',
    );
    await size('Normal').click();

    await expect.poll(() => root.dataset['textSize']).toBeUndefined();
    expect(looks(backend)).toEqual([
      {textSize: 'large'},
      {textSize: 'small'},
      {textSize: 'normal'},
    ]);
    expect(backend.settings.textSize).toBe('normal');
  });

  it('draws all code in another font, size and weight at once, its sample too', async () => {
    const {backend, screen} = await openPage();
    const sample = () => {
      const style = getComputedStyle(screen.container.querySelector('pre')!);
      return [style.fontFamily.split(',')[0], style.fontSize, style.fontWeight];
    };
    await expect.poll(sample).toEqual(['Iosevka', '14px', '500']);

    await page.getByRole('combobox', {name: 'Code font'}).click();
    await page.getByRole('option', {name: 'JetBrains Mono'}).click();
    await page
      .getByRole('group', {name: 'Code size'})
      .getByRole('button', {name: 'Smaller'})
      .click();
    await page
      .getByRole('radiogroup', {name: 'Code weight'})
      .getByRole('radio', {name: 'Bold'})
      .click();

    await expect.poll(sample).toEqual(['"JetBrains Mono"', '13px', '700']);
    expect(backend.settings.codeFont).toEqual({
      family: 'JetBrains Mono',
      size: 13,
      weight: 'bold',
    });
    // The words keep their size, and code its own as they change.
    await size('Large').click();
    await expect.poll(() => root.dataset['textSize']).toBe('large');
    expect(sample()).toEqual(['"JetBrains Mono"', '13px', '700']);
  });

  it('says a font named here isn’t installed, in place of what it is for', async () => {
    await openPage(b => {
      b.settings.codeFont = {
        family: 'No Such Font',
        size: 14,
        weight: 'medium',
      };
    });

    await expect
      .element(page.getByText('No Such Font isn’t installed, so Iosevka shows'))
      .toBeVisible();
    expect(
      page.getByText('diffs, code blocks and what commands print').elements(),
    ).toEqual([]);
  });

  it('reduces motion once turned on here, and keeps it full once turned off', async () => {
    const {backend} = await openPage();
    expect(root.dataset['motion']).toBeUndefined();

    await motion().click();

    await expect.element(motion()).toHaveAttribute('aria-checked', 'true');
    await expect
      .element(page.getByRole('region', {name: 'Reduce motion'}))
      .toMatchTextContent(/^Reduce motionOn/);
    expect(root.dataset['motion']).toBe('reduce');
    await expect
      .element(page.getByRole('status', {name: 'Motion'}))
      .toHaveTextContent('true');
    await motion().click();

    await expect.element(motion()).toHaveAttribute('aria-checked', 'false');
    expect(root.dataset['motion']).toBe('full');
    await expect
      .element(page.getByRole('status', {name: 'Motion'}))
      .toHaveTextContent('false');
    expect(looks(backend)).toEqual([
      {reduceMotion: true},
      {reduceMotion: false},
    ]);
    expect(backend.settings.reduceMotion).toBe(false);
  });

  it('takes the look off the window when the app goes', async () => {
    const {screen} = await openPage(b => {
      Object.assign(b.settings, {
        theme: 'wove',
        textSize: 'large',
        reduceMotion: true,
      });
    });
    await expect.poll(() => root.dataset['theme']).toBe('wove');

    await screen.unmount();

    expect([
      root.dataset['theme'],
      root.dataset['textSize'],
      root.dataset['motion'],
    ]).toEqual([undefined, undefined, undefined]);
  });
});
