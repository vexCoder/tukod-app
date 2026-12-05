/**
 * A path in two: all but its last part, which gives way when there is no
 * room, and its last part with the slash before it, which always shows. So
 * `C:\Users\you\worktrees` truncates in the middle: `C:\Use…\worktrees`.
 */
export function splitPath(path: string): [head: string, tail: string] {
  const trimmed = path.replace(/[\\/]+$/, '');
  const at = Math.max(trimmed.lastIndexOf('\\'), trimmed.lastIndexOf('/'));
  if (at <= 0) return ['', path];
  return [path.slice(0, at), path.slice(at)];
}
