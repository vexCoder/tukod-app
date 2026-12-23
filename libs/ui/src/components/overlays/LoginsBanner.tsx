import {ArrowRight, TriangleAlert} from 'lucide-react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';
import {BANNER, Way} from './CancelledBanner';

export interface LoginsBannerProps {
  /** How many names nothing was picked for yet. */
  count: number;
  /** Goes to where each is picked. */
  onChoose: () => unknown;
  /** Settles them as they are: left out. */
  onLeaveOut: () => unknown;
  className?: string;
}

/**
 * Across the top of a project's tasks until it is settled: its .env files
 * connect to other computers, and what its tasks do about it for now.
 */
export function LoginsBanner({
  count,
  onChoose,
  onLeaveOut,
  className,
}: LoginsBannerProps) {
  return (
    <section
      aria-label="Logins to other computers"
      className={cn(BANNER, className)}
    >
      <Icon
        icon={TriangleAlert}
        size={14}
        className="shrink-0 text-needs-you"
      />
      <span className="shrink-0 text-small leading-16 text-fg-soft">
        {count === 1
          ? '1 login in .env connects to another computer.'
          : `${count} logins in .env connect to other computers.`}
      </span>
      <span className="min-w-0 flex-1 truncate text-small leading-16 text-faint">
        New tasks go without {count === 1 ? 'it' : 'them'}.
      </span>
      <Way
        icon={ArrowRight}
        onClick={onChoose}
        className="font-semibold text-accent-ink hover:text-fg"
      >
        Choose
      </Way>
      <Way onClick={onLeaveOut} className="text-faint hover:text-fg-soft">
        Keep {count === 1 ? 'it' : 'them'} out
      </Way>
    </section>
  );
}
