import {describe, expect, it, vi} from 'vite-plus/test';
import {
  applyLook,
  clearLook,
  crossFade,
  type FadingDocument,
  type Look,
  type LookRoot,
} from './look';

/** A root element that keeps its attributes and variables, as the page's does. */
function root() {
  const attributes = new Map<string, string>();
  const variables = new Map<string, string | null>();
  const element = {
    setAttribute: vi.fn<LookRoot['setAttribute']>((name, value) => {
      attributes.set(name, value);
    }),
    removeAttribute: vi.fn<LookRoot['removeAttribute']>(name => {
      attributes.delete(name);
    }),
    style: {
      setProperty: vi.fn<LookRoot['style']['setProperty']>((name, value) => {
        variables.set(name, value);
      }),
      removeProperty: vi.fn<LookRoot['style']['removeProperty']>(name => {
        variables.delete(name);
        return '';
      }),
    },
  } satisfies LookRoot;
  return {element, attributes, variables};
}

/** Code as it is until it is set. */
const FONTS: Pick<Look, 'codeFont' | 'diffFont'> = {
  codeFont: {family: 'Iosevka', size: 14, weight: 'medium'},
  diffFont: null,
};

describe('applyLook', () => {
  it('sets Wove, Large and reduced motion on the root', () => {
    const {element, attributes} = root();

    applyLook(element, {
      ...FONTS,
      theme: 'wove',
      textSize: 'large',
      reduceMotion: true,
    });

    expect(Object.fromEntries(attributes)).toEqual({
      'data-theme': 'wove',
      'data-text-size': 'large',
      'data-motion': 'reduce',
    });
  });

  it('says full motion once motion is set here and not reduced', () => {
    const {element, attributes} = root();

    applyLook(element, {
      ...FONTS,
      theme: 'dark',
      textSize: 'small',
      reduceMotion: false,
    });

    expect(Object.fromEntries(attributes)).toEqual({
      'data-text-size': 'small',
      'data-motion': 'full',
    });
  });

  it('takes off what Dark, Normal and the system’s motion leave to the defaults', () => {
    const {element, attributes} = root();
    applyLook(element, {
      ...FONTS,
      theme: 'wove',
      textSize: 'large',
      reduceMotion: true,
    });

    applyLook(element, {
      ...FONTS,
      theme: 'dark',
      textSize: 'normal',
      reduceMotion: null,
    });

    expect(Object.fromEntries(attributes)).toEqual({});
    expect(element.removeAttribute.mock.calls).toEqual([
      ['data-theme'],
      ['data-text-size'],
      ['data-motion'],
    ]);
  });
});

describe('applyLook, for code', () => {
  it('sets code’s font, size and weight, and diffs’ own only when they have one', () => {
    const {element, variables} = root();
    const look = {
      theme: 'dark',
      textSize: 'normal',
      reduceMotion: null,
      codeFont: {family: 'Fira "Code"', size: 12, weight: 'regular'},
    } as const;

    applyLook(element, {
      ...look,
      diffFont: {family: 'JetBrains Mono', size: 16, weight: 'bold'},
    });

    const code = {
      '--code-font': '"Fira \\"Code\\""',
      '--code-size': '12px',
      '--code-weight': '400',
    };
    expect(Object.fromEntries(variables)).toEqual({
      ...code,
      '--diff-font': '"JetBrains Mono"',
      '--diff-size': '16px',
      '--diff-weight': '700',
    });

    applyLook(element, {...look, diffFont: null});

    expect(Object.fromEntries(variables)).toEqual(code);
  });
});

describe('clearLook', () => {
  it('takes every look attribute and variable off the root', () => {
    const {element, attributes, variables} = root();
    applyLook(element, {
      ...FONTS,
      theme: 'wove',
      textSize: 'small',
      reduceMotion: false,
    });

    clearLook(element);

    expect(Object.fromEntries(attributes)).toEqual({});
    expect(Object.fromEntries(variables)).toEqual({});
  });
});

describe('crossFade', () => {
  it('makes the change inside a view transition, settling once it is made', async () => {
    const change = vi.fn<() => void>();
    let made = (): void => undefined;
    const startViewTransition = vi.fn<
      NonNullable<FadingDocument['startViewTransition']>
    >(run => ({
      updateCallbackDone: new Promise<void>(resolve => {
        made = () => {
          run();
          resolve();
        };
      }),
    }));

    const fading = crossFade(change, false, {startViewTransition});
    let settled = false;
    void fading.then(() => (settled = true));
    await Promise.resolve();

    expect(startViewTransition).toHaveBeenCalledWith(change);
    expect([change.mock.calls.length, settled]).toEqual([0, false]);
    made();
    await fading;
    expect(change).toHaveBeenCalledTimes(1);
  });

  it('makes the change at once when motion is reduced', async () => {
    const change = vi.fn<() => void>();
    const startViewTransition =
      vi.fn<NonNullable<FadingDocument['startViewTransition']>>();

    await crossFade(change, true, {startViewTransition});

    expect(startViewTransition).not.toHaveBeenCalled();
    expect(change).toHaveBeenCalledTimes(1);
  });

  it('makes the change at once where the page can’t fade', async () => {
    const change = vi.fn<() => void>();

    const fading = crossFade(change, false, {});

    expect(change).toHaveBeenCalledTimes(1);
    await fading;
  });
});
