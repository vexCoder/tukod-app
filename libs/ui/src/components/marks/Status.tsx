import {
  BadgeCheck,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleX,
  LoaderCircle,
  type LucideIcon,
  MessageSquare,
  TriangleAlert,
} from 'lucide-react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';

/** Where a task is, by the backend's names. */
export type TaskStatus =
  | 'planning'
  | 'in_progress'
  | 'done'
  | 'approved'
  | 'cancelled';

/** What a chat's agent is doing, by the backend's names. */
export type ChatStatus = 'working' | 'waiting' | 'idle';

const LOOK: Record<
  TaskStatus | ChatStatus,
  {icon: LucideIcon; tone: string; label: string}
> = {
  planning: {icon: CircleDashed, tone: 'text-muted', label: 'Planning'},
  in_progress: {icon: CircleDot, tone: 'text-working', label: 'In progress'},
  done: {icon: CircleCheck, tone: 'text-done', label: 'Done'},
  approved: {icon: BadgeCheck, tone: 'text-approved', label: 'Approved'},
  cancelled: {icon: CircleX, tone: 'text-faint', label: 'Cancelled'},
  working: {
    icon: LoaderCircle,
    tone: 'animate-spin-slow text-working',
    label: 'working',
  },
  waiting: {icon: TriangleAlert, tone: 'text-needs-you', label: 'waiting'},
  idle: {icon: MessageSquare, tone: 'text-faint', label: 'idle'},
};

export interface StatusProps {
  status: TaskStatus | ChatStatus;
  /** Only the icon, named by the status for assistive tech. */
  iconOnly?: boolean;
  className?: string;
}

/** What a task or chat is doing, as its icon and colour, and its word. */
export function Status({status, iconOnly, className}: StatusProps) {
  const {icon, tone, label} = LOOK[status];
  if (iconOnly) {
    return (
      <span data-status={status} className={cn('inline-flex', className)}>
        <Icon
          icon={icon}
          label={label}
          className={cn(
            tone,
            'transition-[opacity,scale] duration-180 starting:opacity-0 motion-safe:starting:scale-75',
          )}
        />
      </span>
    );
  }
  return (
    <span
      data-status={status}
      className={cn(
        'inline-flex items-center gap-6 text-small text-muted',
        className,
      )}
    >
      <Icon
        key={status}
        icon={icon}
        className={cn(
          tone,
          'transition-[opacity,scale] duration-180 starting:opacity-0 motion-safe:starting:scale-75',
        )}
      />
      {label}
    </span>
  );
}
