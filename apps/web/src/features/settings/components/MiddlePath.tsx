import {cn} from '@tukod/ui';
import {splitPath} from '../utils/paths';

/**
 * A path in Iosevka 12 that fills its room and, short of it, truncates in
 * the middle, keeping its last part: `C:\Users\yo…\worktrees`.
 */
export function MiddlePath({
  path,
  className,
}: {
  path: string;
  className?: string;
}) {
  const [head, tail] = splitPath(path);
  return (
    <span
      title={path}
      className={cn(
        'flex min-w-0 font-mono text-small whitespace-nowrap text-fg-soft select-text',
        className,
      )}
    >
      <span className="min-w-0 truncate">{head}</span>
      <span className="shrink-0">{tail}</span>
    </span>
  );
}
