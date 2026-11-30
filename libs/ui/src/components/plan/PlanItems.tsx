import {Button} from '@ui-sdk/react/button';
import {
  BadgeCheck,
  BadgeX,
  Milestone as MilestoneIcon,
  Pencil,
  Target,
  X,
} from 'lucide-react';
import type {ComponentProps, ReactNode} from 'react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';
import {useEntering} from '../lists/SlideList';
import {type ColumnColor, ColumnMark} from '../marks/ColumnMark';
import {Count} from '../marks/Count';
import {type ChatStatus} from '../marks/Status';

type Render = ComponentProps<typeof Button>['render'];

const ACTION =
  'inline-flex cursor-default text-muted outline-none hover:text-fg-soft focus-visible:text-fg';

/** Edit and remove, after any of the row's own, shown while their row is hovered or focused. */
function RowActions({
  name,
  onEdit,
  onRemove,
  children,
}: {
  name: string;
  onEdit?: () => unknown;
  onRemove?: () => unknown;
  /** The row's own actions, before edit and remove. */
  children?: ReactNode;
}) {
  if (!onEdit && !onRemove && !children) return null;
  return (
    // Over the row's link, which covers the whole row.
    <span className="relative flex shrink-0 items-center gap-6 opacity-0 transition-opacity duration-120 group-focus-within:opacity-100 group-hover:opacity-100">
      {children}
      {onEdit && (
        <Button aria-label={`Edit ${name}`} onClick={onEdit} className={ACTION}>
          <Icon icon={Pencil} size={12} />
        </Button>
      )}
      {onRemove && (
        <Button
          aria-label={`Remove ${name}`}
          onClick={onRemove}
          className={ACTION}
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
  // It fades in when it comes, but not with its list's first show.
  const entering = useEntering();
  return (
    <div
      className={cn(
        'group flex flex-col gap-1 py-4 transition duration-180',
        entering && 'starting:opacity-0 motion-safe:starting:translate-y-2',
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

interface NumberedMilestone {
  number: number;
  title: string;
  description?: string;
  /** How many of its work items are approved, of how many. */
  approved: {count: number; of: number};
  onEdit?: () => unknown;
  onRemove?: () => unknown;
}

interface NoMilestone {
  /** None: the work items in no milestone, under a muted No milestone. */
  number: null;
}

export type MilestoneItemProps = (NumberedMilestone | NoMilestone) & {
  /** Its work items. */
  children?: ReactNode;
  className?: string;
};

/**
 * A milestone on the plan: its head, what it covers, and its work items
 * under it. With no number, it holds the work items in none, under a muted
 * No milestone, with no count, line or actions.
 */
export function MilestoneItem(props: MilestoneItemProps) {
  const {children, className} = props;
  if (props.number === null) {
    return (
      <section
        aria-label="No milestone"
        className={cn('flex flex-col pt-4 pb-8', className)}
      >
        <h3 className="flex items-center gap-8 py-4 text-body font-semibold text-muted">
          <Icon icon={MilestoneIcon} className="text-faint" />
          No milestone
        </h3>
        {children}
      </section>
    );
  }
  const {number, title, description, approved, onEdit, onRemove} = props;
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

// Whole class names, so Tailwind finds them. The dot breathes while its agent works.
const DOT: Record<Exclude<ChatStatus, 'idle'>, string> = {
  working: 'bg-working animate-breathe',
  waiting: 'bg-needs-you',
};

export interface PlanWorkItemProps {
  number: number;
  title: string;
  /** What its agent is doing, if it has one: a dot and its word. */
  session?: ChatStatus;
  /** How many of its test cases passed, of how many, shown as `1/2`. */
  tests?: {passed: number; total: number};
  /** The column it is in: its colour mark and name. */
  column: {name: string; color: ColumnColor};
  /** Its column counts as done: its title goes muted. */
  done?: boolean;
  approved?: boolean;
  /** Approves it, or takes the approval back, from its row. */
  onApprovedChange?: (approved: boolean) => unknown;
  onEdit?: () => unknown;
  onRemove?: () => unknown;
  onOpen?: () => unknown;
  /** Opens it as another element, like a router's link. */
  render?: Render;
  className?: string;
}

/**
 * A work item under its milestone: its number and title, what its agent is
 * doing, its tests, its column, and whether it is approved. Approving it,
 * editing and removing it show while it is hovered.
 */
export function PlanWorkItem({
  number,
  title,
  session,
  tests,
  column,
  done,
  approved,
  onApprovedChange,
  onEdit,
  onRemove,
  onOpen,
  render,
  className,
}: PlanWorkItemProps) {
  const name = `W${number}`;
  return (
    <div
      className={cn(
        'group relative flex items-center gap-10 py-6 pl-20 hover:bg-hover',
        className,
      )}
    >
      <span className="font-mono text-small text-faint">{name}</span>
      <Button
        onClick={onOpen}
        render={render}
        className={cn(
          'min-w-0 flex-1 cursor-default truncate text-left text-body outline-none after:absolute after:inset-0 focus-visible:after:outline-1 focus-visible:after:outline-accent',
          done ? 'text-muted' : 'text-fg',
        )}
      >
        {title}
      </Button>
      {session && session !== 'idle' && (
        <span
          data-session={session}
          className="flex shrink-0 items-center gap-6 text-caption text-muted"
        >
          <span
            aria-hidden
            className={cn('size-6 rounded-full', DOT[session])}
          />
          {session}
        </span>
      )}
      {tests && (
        <span
          aria-label={`${tests.passed} of ${tests.total} tests passed`}
          className="shrink-0 font-mono text-caption text-faint"
        >
          {tests.passed}/{tests.total}
        </span>
      )}
      <ColumnMark color={column.color} className="w-96 shrink-0">
        <span className="truncate">{column.name}</span>
      </ColumnMark>
      <span className="flex size-16 shrink-0 items-center justify-center">
        {approved && (
          <Icon icon={BadgeCheck} label="Approved" className="text-approved" />
        )}
      </span>
      <RowActions name={name} onEdit={onEdit} onRemove={onRemove}>
        {onApprovedChange && (
          <Button
            aria-label={approved ? `Unapprove ${name}` : `Approve ${name}`}
            onClick={() => onApprovedChange(!approved)}
            className={ACTION}
          >
            <Icon icon={approved ? BadgeX : BadgeCheck} />
          </Button>
        )}
      </RowActions>
    </div>
  );
}
