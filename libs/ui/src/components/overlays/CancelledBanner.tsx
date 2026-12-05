import {Button} from '@ui-sdk/react/button';
import {CircleX, type LucideIcon, RotateCcw, Trash2} from 'lucide-react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';

export interface CancelledBannerProps {
  /** How long ago it was cancelled, like `3 days`. */
  ago: string;
  /** Brings it back as it was. */
  onRestore: () => unknown;
  /** Asks first, then removes it. */
  onRemove: () => unknown;
  /** Its sides, like `px-48`, to match the page under it; 20 otherwise. */
  className?: string;
}

/**
 * Across the top of a cancelled task's plan or board, which can only be
 * read: when it was cancelled, what was kept, and the two ways on, Restore
 * and Remove…. 36 high, on the band, over a faint line.
 */
export function CancelledBanner({
  ago,
  onRestore,
  onRemove,
  className,
}: CancelledBannerProps) {
  return (
    <section
      aria-label="Cancelled"
      className={cn(
        // 36 high with its line, which the design draws inside: 10, 16 of words, 9 and the line.
        'flex shrink-0 items-center gap-10 border-b border-line bg-band px-20 pt-10 pb-9',
        className,
      )}
    >
      <Icon icon={CircleX} size={14} className="shrink-0 text-faint" />
      <span className="shrink-0 text-small leading-16 text-fg-soft">
        Cancelled {ago} ago.
      </span>
      <span className="min-w-0 flex-1 truncate text-small leading-16 text-faint">
        Its agents are stopped; its worktree and branch are kept.
      </span>
      <Way
        icon={RotateCcw}
        onClick={onRestore}
        className="font-semibold text-accent-ink hover:text-fg"
      >
        Restore
      </Way>
      <Way
        icon={Trash2}
        onClick={onRemove}
        className="text-faint hover:text-fg-soft"
      >
        Remove…
      </Way>
    </section>
  );
}

/** One way on from the banner: its mark, then its word. */
function Way({
  icon,
  children,
  onClick,
  className,
}: {
  icon: LucideIcon;
  children: string;
  onClick: () => unknown;
  className: string;
}) {
  return (
    <Button
      onClick={onClick}
      className={cn(
        'inline-flex shrink-0 cursor-default items-center gap-6 text-small leading-16 outline-none transition-colors duration-120 focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent-ink',
        className,
      )}
    >
      <Icon icon={icon} size={12} />
      {children}
    </Button>
  );
}
