import {Button} from '@ui-sdk/react/button';
import {
  Archive,
  CircleX,
  type LucideIcon,
  LoaderCircle,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type {ReactNode} from 'react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';

/** 36 high with its line, which the design draws inside: 10, 16 of words, 9 and the line. */
export const BANNER =
  'flex shrink-0 items-center gap-10 border-b border-line bg-band px-20 pt-10 pb-9';

export interface CancelledBannerProps {
  /** How long ago it was cancelled, like `3 days`. */
  ago: string;
  /** Brings it back as it was. */
  onRestore: () => unknown;
  /** Asks first, then deletes it. */
  onDelete: () => unknown;
  /** Its sides, like `px-48`, to match the page under it; 20 otherwise. */
  className?: string;
}

/**
 * Across the top of a cancelled task's plan or board, which can only be
 * read: when it was cancelled, what was kept, and the two ways on, Restore
 * and Delete…. 36 high, on the band, over a faint line.
 */
export function CancelledBanner({
  ago,
  onRestore,
  onDelete,
  className,
}: CancelledBannerProps) {
  return (
    <section aria-label="Cancelled" className={cn(BANNER, className)}>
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
        onClick={onDelete}
        className="text-faint hover:text-fg-soft"
      >
        Delete task…
      </Way>
    </section>
  );
}

export interface ArchivedBannerProps {
  /** How long ago it was archived, like `3 days`. */
  ago: string;
  /** Asks first, then deletes it. */
  onDelete: () => unknown;
  /** Its sides, like `px-48`, to match the page under it; 20 otherwise. */
  className?: string;
}

/** Across the top of an archived task's pages, as the cancelled one is: when, and the way on. */
export function ArchivedBanner({
  ago,
  onDelete,
  className,
}: ArchivedBannerProps) {
  return (
    <section aria-label="Archived" className={cn(BANNER, className)}>
      <Icon icon={Archive} size={14} className="shrink-0 text-faint" />
      <span className="shrink-0 text-small leading-16 text-fg-soft">
        Archived {ago} ago.
      </span>
      <span className="min-w-0 flex-1 truncate text-small leading-16 text-faint">
        You can read it, not change it.
      </span>
      <Way
        icon={Trash2}
        onClick={onDelete}
        className="text-faint hover:text-fg-soft"
      >
        Delete task…
      </Way>
    </section>
  );
}

export interface CleaningBannerProps {
  /** What is being done, like `Archiving`. */
  doing: string;
  /** Its sides, like `px-48`, to match the page under it; 20 otherwise. */
  className?: string;
}

/** Across the top of a task's pages while its folder goes, before it is archived or deleted. */
export function CleaningBanner({doing, className}: CleaningBannerProps) {
  return (
    <section aria-label={doing} className={cn(BANNER, className)}>
      <Icon
        icon={LoaderCircle}
        size={14}
        className="shrink-0 animate-spin-slow text-faint"
      />
      <span className="shrink-0 text-small leading-16 text-fg-soft">
        {doing}…
      </span>
      <span className="min-w-0 flex-1 truncate text-small leading-16 text-faint">
        Its agents stop first, then its folder goes.
      </span>
    </section>
  );
}

/** One way on from a banner: its mark, if any, then its word. */
export function Way({
  icon,
  children,
  onClick,
  className,
}: {
  icon?: LucideIcon;
  children: ReactNode;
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
      {icon && <Icon icon={icon} size={12} />}
      {children}
    </Button>
  );
}
