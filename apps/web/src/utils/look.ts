// How tukod looks, applied to the whole window: libs/ui reads the theme, the
// text size, code's font and reduced motion from the page's root element.
import {quoted} from '@tukod/ui';
import type {AppSettings, CodeFont} from '@/lib/api';

/** The settings that change how tukod looks. */
export type Look = Pick<
  AppSettings,
  'theme' | 'textSize' | 'codeFont' | 'diffFont' | 'reduceMotion'
>;

/** The root element's attributes and variables, as far as the look sets them. */
export type LookRoot = Pick<Element, 'setAttribute' | 'removeAttribute'> & {
  style: Pick<CSSStyleDeclaration, 'setProperty' | 'removeProperty'>;
};

/** Sets an attribute, or removes it for `null`. */
function set(root: LookRoot, name: string, value: string | null): void {
  if (value === null) root.removeAttribute(name);
  else root.setAttribute(name, value);
}

const WEIGHTS: Record<CodeFont['weight'], string> = {
  regular: '400',
  medium: '500',
  bold: '700',
};

/** Sets the variables what is drawn in `kind`'s font reads, or removes them for `null`. */
function setFont(
  root: LookRoot,
  kind: 'code' | 'diff',
  font: CodeFont | null,
): void {
  const values = {
    font: font && quoted(font.family),
    size: font && `${font.size}px`,
    weight: font && WEIGHTS[font.weight],
  };
  for (const [name, value] of Object.entries(values)) {
    if (value === null) root.style.removeProperty(`--${kind}-${name}`);
    else root.style.setProperty(`--${kind}-${name}`, value);
  }
}

/**
 * Puts the look on the root element: `data-theme` for a theme other than
 * Dark, `data-text-size` for a size other than Normal, and `data-motion`
 * once reduced motion is set here; without it, the system's applies. Code's
 * font goes in `--code-*`, and diffs' own, if they have one, in `--diff-*`.
 */
export function applyLook(root: LookRoot, look: Look): void {
  set(root, 'data-theme', look.theme === 'dark' ? null : look.theme);
  set(
    root,
    'data-text-size',
    look.textSize === 'normal' ? null : look.textSize,
  );
  set(
    root,
    'data-motion',
    look.reduceMotion === null ? null : look.reduceMotion ? 'reduce' : 'full',
  );
  setFont(root, 'code', look.codeFont);
  setFont(root, 'diff', look.diffFont);
}

/** Takes the look off the root element: Dark, Normal, code's usual font, and the system's motion. */
export function clearLook(root: LookRoot): void {
  for (const name of ['data-theme', 'data-text-size', 'data-motion']) {
    root.removeAttribute(name);
  }
  setFont(root, 'code', null);
  setFont(root, 'diff', null);
}

/** The page, as far as it can cross-fade a change with a view transition. */
export interface FadingDocument {
  startViewTransition?: (change: () => void) => {
    updateCallbackDone: Promise<void>;
  };
}

/**
 * Makes `change` to the page so the whole window cross-fades to it, or at
 * once when motion is reduced (`still`) or the page can't fade. It settles
 * once the change is made.
 */
export function crossFade(
  change: () => void,
  still: boolean,
  page: FadingDocument = document,
): Promise<void> {
  if (still || typeof page.startViewTransition !== 'function') {
    change();
    return Promise.resolve();
  }
  return page.startViewTransition(change).updateCallbackDone;
}
