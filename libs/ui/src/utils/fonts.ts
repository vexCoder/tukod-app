/** The fonts for code that ship with tukod, so they are always there. */
export const CODE_FAMILIES = ['Iosevka', 'JetBrains Mono'] as const;

/** Letters whose widths differ most from one font to the next. */
const SAMPLE = 'mmmmmmmmmmlliI10WQ@#';

/** A font's name as CSS takes it. */
export function quoted(family: string): string {
  return `"${family.replace(/["\\]/g, '\\$&')}"`;
}

/**
 * Whether a font is on this computer. A browser doesn't say, but text in a
 * font that isn't there is as wide as in the one that stands in for it.
 */
export function isInstalled(family: string): boolean {
  if (CODE_FAMILIES.some(f => f.toLowerCase() === family.toLowerCase()))
    return true;
  const context = document.createElement('canvas').getContext('2d');
  if (!context) return false;
  const width = (font: string) => {
    context.font = `72px ${font}`;
    return context.measureText(SAMPLE).width;
  };
  return ['monospace', 'serif'].some(
    other => width(`${quoted(family)}, ${other}`) !== width(other),
  );
}
