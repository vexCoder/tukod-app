import {Button} from '@ui-sdk/react/button';
import {
  Milestone as MilestoneIcon,
  Pencil,
  Plus,
  Target,
  X,
} from 'lucide-react';
import type {ComponentProps, ReactNode} from 'react';
import StatusMark, {type StatusMarkProps} from '../../bits/StatusMark';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';
import {useEntering} from '../lists/SlideList';
import {MARK_COLUMN, NUMBER_COLUMN, UNDER_WORDS} from './columns';

type Render = ComponentProps<typeof Button>['render'];

const ACTION =
  'inline-flex cursor-default text-muted outline-none hover:text-fg-soft focus-visible:text-fg';

/** Edit and remove, after any of the row's own, shown while their row is hovered or focused. */
export function RowActions({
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
        'group flex flex-col gap-1 py-4 transition duration-180 select-text',
        entering && 'starting:opacity-0 motion-safe:starting:translate-y-2',
        className,
      )}
    >
      <div className="flex items-start">
        <span className={cn(MARK_COLUMN, 'h-20 items-center')}>
          <Icon icon={Target} className="text-muted" />
        </span>
        <span className={cn(NUMBER_COLUMN, 'leading-20 text-faint')}>
          G{number}
        </span>
        <span className="min-w-0 flex-1 text-body text-fg-soft">{text}</span>
        <RowActions name={`G${number}`} onEdit={onEdit} onRemove={onRemove} />
      </div>
      {description && (
        <p className={cn(UNDER_WORDS, 'pb-2 text-small text-faint')}>
          {description}
        </p>
      )}
    </div>
  );
}

interface NumberedMilestone {
  number: number;
  title: string;
  description?: string;
  /** Adds a work item to it. */
  onAdd?: () => unknown;
  onEdit?: () => unknown;
  onRemove?: () => unknown;
}

interface NoMilestone {
  /** None: the work items in no milestone, with no head. */
  number: null;
}

export type MilestoneItemProps = (NumberedMilestone | NoMilestone) & {
  /** Its work items. */
  children?: ReactNode;
  className?: string;
};

/**
 * A milestone on the plan: its head, what it covers, and its work items
 * under it. With no number, it only holds the work items in none.
 */
export function MilestoneItem(props: MilestoneItemProps) {
  const {children, className} = props;
  if (props.number === null) {
    return (
      <section
        aria-label="No milestone"
        className={cn('flex flex-col', className)}
      >
        {children}
      </section>
    );
  }
  const {number, title, description, onAdd, onEdit, onRemove} = props;
  return (
    <section
      aria-label={`M${number} ${title}`}
      className={cn('flex flex-col pb-6', className)}
    >
      <div className="group flex min-h-28 items-center hover:bg-hover">
        <span className={MARK_COLUMN}>
          <Icon icon={MilestoneIcon} className="text-muted" />
        </span>
        <span className={cn(NUMBER_COLUMN, 'text-faint')}>M{number}</span>
        <h3 className="min-w-0 flex-1 text-body font-semibold text-fg-soft select-text">
          {title}
        </h3>
        <RowActions name={`M${number}`} onEdit={onEdit} onRemove={onRemove}>
          {onAdd && (
            <Button
              aria-label="Add work item"
              title="Add work item"
              onClick={onAdd}
              className={ACTION}
            >
              <Icon icon={Plus} />
            </Button>
          )}
        </RowActions>
      </div>
      {description && (
        <p
          className={cn(UNDER_WORDS, 'pb-4 text-small text-faint select-text')}
        >
          {description}
        </p>
      )}
      {children}
    </section>
  );
}

/** Where a work item is: not started, being done now, or done. */
export type PlanItemStatus = 'todo' | 'active' | 'done';

const STATES: Record<PlanItemStatus, {label: string; tone: string}> = {
  todo: {label: 'To do', tone: 'text-faint'},
  active: {label: 'Being done', tone: 'text-working'},
  done: {label: 'Done', tone: 'text-done'},
};

export interface WorkItemMarkProps {
  status: PlanItemStatus;
  size?: StatusMarkProps['size'];
  className?: string;
}

/** Where a work item is, as its mark: React Bits' Status Mark in the status's colour. */
export function WorkItemMark({status, size, className}: WorkItemMarkProps) {
  const {label, tone} = STATES[status];
  return (
    <StatusMark
      status={status}
      label={label}
      size={size}
      className={cn(tone, className)}
    />
  );
}

export interface SideWorkItemProps {
  number: number;
  title: string;
  status: PlanItemStatus;
  /** Opens it, as a router's link. */
  render: Render;
}

const SIDE_TITLE: Record<PlanItemStatus, string> = {
  todo: 'text-fg-soft',
  active: 'text-fg',
  done: 'text-faint',
};

/** A work item beside the page: where it is, and its number and title on one line. */
export function SideWorkItem({
  number,
  title,
  status,
  render,
}: SideWorkItemProps) {
  return (
    <Button
      render={render}
      title={title}
      className="flex cursor-default items-center text-body outline-none hover:bg-hover focus-visible:outline-1 focus-visible:outline-accent-ink"
    >
      <WorkItemMark status={status} size={14} className="mr-8" />
      <span className="min-w-30 shrink-0 pr-8 font-mono text-small text-faint">
        W{number}
      </span>
      <span className={cn('min-w-0 flex-1 truncate', SIDE_TITLE[status])}>
        {title}
      </span>
    </Button>
  );
}

export interface PlanWorkItemProps {
  number: number;
  title: string;
  /** Not started, being done now, or done. */
  status: PlanItemStatus;
  /** Its agent waits on you. */
  waiting?: boolean;
  /** You asked for changes to it, which aren't done yet. */
  changes?: boolean;
  /** How many of its test cases passed, of how many, shown as `1 of 2 tests`, or `no tests`. */
  tests?: {passed: number; total: number};
  onEdit?: () => unknown;
  onRemove?: () => unknown;
  onOpen?: () => unknown;
  /** Opens it as another element, like a router's link. */
  render?: Render;
  className?: string;
}

/**
 * A work item under its milestone, as a checklist's line: where it is, its
 * number and title, what waits on you, and its tests. Editing and removing
 * it show while it is hovered.
 */
export function PlanWorkItem({
  number,
  title,
  status,
  waiting = false,
  changes = false,
  tests,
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
        'group relative flex min-h-28 items-center hover:bg-hover',
        className,
      )}
    >
      <span className={MARK_COLUMN}>
        <WorkItemMark status={status} />
      </span>
      <span className={cn(NUMBER_COLUMN, 'text-faint')}>{name}</span>
      <Button
        onClick={onOpen}
        render={render}
        className={cn(
          'min-w-0 flex-1 cursor-default truncate text-left text-body outline-none select-text after:absolute after:inset-0 focus-visible:after:outline-1 focus-visible:after:outline-accent-ink',
          status === 'done' ? 'text-muted' : 'text-fg',
        )}
      >
        {title}
      </Button>
      <span className="flex shrink-0 items-center gap-10 pl-20">
        <RowActions name={name} onEdit={onEdit} onRemove={onRemove} />
        {(waiting || changes) && (
          <span className="text-caption text-needs-you">
            {waiting ? 'Needs you' : 'Changes asked for'}
          </span>
        )}
        {tests && (
          <span
            aria-label={
              tests.total === 0
                ? undefined
                : `${tests.passed} of ${tests.total} tests passed`
            }
            className="font-mono text-caption text-faint"
          >
            {tests.total === 0
              ? 'no tests'
              : `${tests.passed} of ${tests.total} ${tests.total === 1 ? 'test' : 'tests'}`}
          </span>
        )}
      </span>
    </div>
  );
}
