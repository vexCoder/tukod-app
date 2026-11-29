import {type LucideIcon, MessageSquare} from 'lucide-react';
import type {ReactNode} from 'react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';

export interface EmptyStateProps {
  icon: LucideIcon;
  /** What's missing, like `No tasks yet`. */
  title: string;
  /** What would be here, in a line. */
  children: ReactNode;
  /** The one way to start, like a New task button. */
  action?: ReactNode;
  /** Something to ask the chat instead, shown in quotes, like `Plan a task for signing in with Google.` */
  ask?: string;
  /** page: a whole page's. column: one in a board column. */
  size?: 'page' | 'column';
  className?: string;
}

/** What's missing, and the one way to start. */
export function EmptyState({
  icon,
  title,
  children,
  action,
  ask,
  size = 'page',
  className,
}: EmptyStateProps) {
  const page = size === 'page';
  return (
    <div
      className={cn(
        'flex animate-beat-in flex-col items-center text-center',
        page ? 'gap-10 pt-140' : 'gap-8 px-8 py-24',
        className,
      )}
    >
      <Icon icon={icon} size={page ? 28 : 16} className="text-faint" />
      <h2
        className={cn(
          'font-semibold',
          page ? 'text-title text-fg' : 'text-body text-fg-soft',
        )}
      >
        {title}
      </h2>
      <p
        className={cn(
          page ? 'text-body text-muted' : 'max-w-200 text-small text-faint',
        )}
      >
        {children}
      </p>
      {action}
      {ask && (
        <p className="flex items-center gap-6 pt-6 text-small text-faint italic">
          <Icon icon={MessageSquare} size={12} />“{ask}”
        </p>
      )}
    </div>
  );
}
