import {BadgeCheck} from 'lucide-react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';

export interface ApprovedBannerProps {
  /** How long ago it was approved, like `3 days`. */
  ago: string;
  /** Its sides, like `px-48`, to match the page under it; 20 otherwise. */
  className?: string;
}

/**
 * Across the top of an approved task's pages, which can only be read: when
 * it was approved, and that its folders are gone while its branches stay.
 * Built like the cancelled banner: 36 high, on the band, over a faint line.
 */
export function ApprovedBanner({ago, className}: ApprovedBannerProps) {
  return (
    <section
      aria-label="Approved"
      className={cn(
        'flex shrink-0 items-center gap-10 border-b border-line bg-band px-20 pt-10 pb-9',
        className,
      )}
    >
      <Icon icon={BadgeCheck} size={14} className="shrink-0 text-approved" />
      <span className="shrink-0 text-small leading-16 text-fg-soft">
        Approved {ago} ago.
      </span>
      <span className="min-w-0 flex-1 truncate text-small leading-16 text-faint">
        Its folders are gone; its branches stay.
      </span>
    </section>
  );
}
