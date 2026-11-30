import {Button} from '@ui-sdk/react/button';
import {
  BadgeCheck,
  Milestone as MilestoneIcon,
  Pencil,
  Target,
  X,
} from 'lucide-react';
import type {ComponentProps, ReactNode} from 'react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';
import {Count} from '../marks/Count';
import {type ChatStatus} from '../marks/Status';

type Render = ComponentProps<typeof Button>['render'];

/** Edit and remove, shown while their row is hovered or focused. */
function RowActions({
  name,
  onEdit,
  onRemove,
}: {
  name: string;
  onEdit?: () => unknown;
  onRemove?: () => unknown;
}) {
  if (!onEdit && !onRemove) return null;
  const action =
    'inline-flex cursor-default text-muted outline-none hover:text-fg-soft focus-visible:text-fg';
  return (
    <span className="flex items-center gap-6 opacity-0 transition-opacity duration-120 group-focus-within:opacity-100 group-hover:opacity-100">
      {onEdit && (
        <Button aria-label={`Edit ${name}`} onClick={onEdit} className={action}>
          <Icon icon={Pencil} size={12} />
        </Button>
      )}
      {onRemove && (
        <Button
          aria-label={`Remove ${name}`}
          onClick={onRemove}
          className={action}
        >
          <Icon icon={X} />
        </Button>
      )}
    </span>
  );
}

export interface GoalItemProps {
  number: number;
  text: string;
  /** What it means, in more words, faint under it. */
  description?: string;
  onEdit?: () => unknown;
  onRemove?: () => unknown;
  className?: string;
}

/** A goal on the plan: something true once the task is done, its description under it. */
export function GoalItem({
  number,
  text,
  description,
  onEdit,
  onRemove,
  className,
}: GoalItemProps) {
  return (
    <div
      className={cn(
        'group flex flex-col gap-1 py-4 transition duration-180 starting:opacity-0 motion-safe:starting:translate-y-2',
        className,
      )}
    >
      <div className="flex items-center gap-8">
        <Icon icon={Target} className="text-muted" />
        <span className="font-mono text-small text-faint">G{number}</span>
        <span className="flex-1 text-body text-fg-soft">{text}</span>
        <RowActions name={`G${number}`} onEdit={onEdit} onRemove={onRemove} />
      </div>
      {description && (
        <p className="pb-2 pl-40 text-small text-faint">{description}</p>
      )}
    </div>
  );
}

export interface MilestoneItemProps {
  number: number;
  title: string;
  description?: string;
  /** How many of its work items are approved, of how many. */
  approved: {count: number; of: number};
  /** Its work items. */
  children?: ReactNode;
  onEdit?: () => unknown;
  onRemove?: () => unknown;
  className?: string;
}

/** A milestone on the plan: its head, what it covers, and its work items under it. */
export function MilestoneItem({
  number,
  title,
  description,
  approved,
  children,
  onEdit,
  onRemove,
  className,
}: MilestoneItemProps) {
  return (
    <section
      aria-label={`M${number} ${title}`}
      className={cn('flex flex-col pt-4 pb-8', className)}
    >
      <div className="group relative flex items-center gap-8 py-4 hover:bg-hover">
        <Icon icon={MilestoneIcon} className="text-muted" />
        <span className="font-mono text-small text-faint">M{number}</span>
        <h3 className="text-body font-semibold text-fg">{title}</h3>
        <span className="text-small text-faint">
          <Count value={approved.count} /> of {approved.of} approved
        </span>
        <span className="flex-1" />
        <RowActions name={`M${number}`} onEdit={onEdit} onRemove={onRemove} />
        {/* A thin line under the head fills as its work items are approved. */}
        <span
          aria-hidden
          className="absolute right-0 bottom-0 left-0 h-1 bg-line"
        >
          <span
            data-approved-line
            className="block h-full origin-left bg-approved transition-[scale] duration-260 ease-out"
            style={{
              scale: `${approved.of === 0 ? 0 : approved.count / approved.of} 1`,
            }}
          />
        </span>
      </div>
      {description && (
        <p className="pb-2 pl-20 text-small text-faint">{description}</p>
      )}
      {children}
    </section>
  );
}

export interface PlanWorkItemProps {
  number: number;
  title: string;
  /** What its agent is doing, if it has one. */
  session?: ChatStatus;
  /** The column it is in. */
  column: string;
  approved?: boolean;
  onOpen?: () => unknown;
  /** Opens it as another element, like a router's link. */
  render?: Render;
}

/** A work item under its milestone: its number and title, its agent, its column, and whether it is approved. */
export function PlanWorkItem({
  number,
  title,
  session,
  column,
  approved,
  onOpen,
  render,
}: PlanWorkItemProps) {
  return (
    <div className="relative flex items-center gap-10 py-6 pl-20 hover:bg-hover">
      <span className="font-mono text-small text-faint">W{number}</span>
      <Button
        onClick={onOpen}
        render={render}
        className="min-w-0 flex-1 cursor-default truncate text-left text-body text-fg outline-none after:absolute after:inset-0 focus-visible:after:outline-1 focus-visible:after:outline-accent"
      >
        {title}
      </Button>
      {session && session !== 'idle' && (
        <span className="text-caption text-muted">{session}</span>
      )}
      <span className="w-96 truncate text-small text-muted">{column}</span>
      <span className="flex size-16 items-center justify-center">
        {approved && (
          <Icon icon={BadgeCheck} label="Approved" className="text-approved" />
        )}
      </span>
    </div>
  );
}
