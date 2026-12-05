import {useMemo, useSyncExternalStore} from 'react';

/** The themes tukod draws in, as the page's `data-theme` names them. */
export type ThemeName = 'dark' | 'wove';

function current(): ThemeName {
  return document.documentElement.dataset['theme'] === 'wove' ? 'wove' : 'dark';
}

function subscribe(changed: () => void): () => void {
  const observer = new MutationObserver(changed);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });
  return () => observer.disconnect();
}

/** The theme the page is drawn in now. What uses it draws again when it changes. */
export function useTheme(): ThemeName {
  return useSyncExternalStore(subscribe, current, () => 'dark');
}

/**
 * A colour role's value in the theme now, like `muted` for
 * `--color-muted`: for what can't read CSS variables, like a canvas.
 */
export function useRoleColor(role: string): string {
  const theme = useTheme();
  return useMemo(
    () =>
      getComputedStyle(document.documentElement)
        .getPropertyValue(`--color-${role}`)
        .trim(),
    // It's read again when the theme changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [role, theme],
  );
}
