/**
 * Whether a path matches a pattern like `src/db/**` or `*.sql`: `**` is any
 * folders, `*` anything but a slash, `?` one character. A pattern without a
 * slash matches a file's name anywhere.
 */
export function globOf(pattern: string): (path: string) => boolean {
  const glob = pattern
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.?\//, '');
  let source = '';
  for (let at = 0; at < glob.length; at += 1) {
    const char = glob[at] as string;
    if (char === '*' && glob[at + 1] === '*') {
      at += 1;
      // `**/` is whole folders, or none: it never matches part of a name.
      if (glob[at + 1] === '/') {
        source += '(?:.*/)?';
        at += 1;
      } else source += '.*';
    } else if (char === '*') {
      source += '[^/]*';
    } else if (char === '?') {
      source += '[^/]';
    } else {
      source += char.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  const whole = new RegExp(`^${source}$`);
  const named = !glob.includes('/');
  return path =>
    whole.test(path) || (named && whole.test(path.split('/').at(-1) ?? ''));
}
