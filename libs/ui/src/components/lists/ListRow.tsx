import {Button} from '@ui-sdk/react/button';
import type {LucideIcon} from 'lucide-react';
import {motion} from 'motion/react';
import {type ComponentProps, type ReactNode, useContext} from 'react';
import {cn} from '../../utils/cn';
import {GLIDE} from '../../utils/motion';
import {Icon} from '../base/Icon';
import {Count} from '../marks/Count';
import {InGroup} from './in-group';

export interface ListRowProps {
  /** Before everything, like a task's status. */
  icon?: ReactNode;
  /** Its id, like `TUK-12`, faint and mono before its title. */
  id?: string;
  title: ReactNode;
  /** The title is a path or a key, shown mono. */
  mono?: boolean;
  /** The title is muted, as a cancelled task's is. */
  muted?: boolean;
  /** One line about it, like an event line. */
  line?: ReactNode;
  /** Faint at the end, like its count of work items, type and age. */
  meta?: ReactNode;
  /** Shown at all times, before its meta, like Restore on a cancelled task: a RowAction. */
  action?: ReactNode;
  /** Shown while hovered or focused, like edit and remove. */
  actions?: ReactNode;
  /** It is the one shown now. */
  open?: boolean;
  /** Opens it. Without one, the row is only shown. */
  onOpen?: () => unknown;
  /** Opens it as another element, like a router's link. */
  render?: ComponentProps<typeof Button>['render'];
  /** Who it is across the list, like a task's id: it glides to a new group instead of jumping. */
  glideId?: string;
  className?: string;
}

/**
 * A row, 38 high: its icon, id, title, one line about it, and its meta.
 * The whole row opens it; its actions show while it is hovered.
 */
export function ListRow({
  icon,
  id,
  title,
  mono,
  muted,
  line,
  meta,
  action,
  actions,
  open,
  onOpen,
  render,
  glideId,
  className,
}: ListRowProps) {
  const opens = onOpen !== undefined || render !== undefined;
  const inGroup = useContext(InGroup);
  const name = (
    <span
      className={cn(
        'truncate',
        mono ? 'font-mono text-small' : 'text-body',
        muted ? 'text-muted' : 'text-fg',
      )}
    >
      {title}
    </span>
  );
  return (
    <motion.div
      layoutId={glideId}
      layout={glideId === undefined ? false : 'position'}
      transition={GLIDE}
      data-open={open ? '' : undefined}
      className={cn(
        'group relative flex h-row items-center gap-12 pr-20 transition-colors duration-120 hover:bg-hover data-open:bg-hover',
        inGroup ? 'pl-40' : 'pl-20',
        className,
      )}
    >
      {icon}
      {id && (
        <span className="w-52 shrink-0 font-mono text-small text-faint">
          {id}
        </span>
      )}
      {opens ? (
        <Button
          onClick={onOpen}
          render={render}
          aria-current={open ? 'page' : undefined}
          className="min-w-0 cursor-default truncate text-left outline-none after:absolute after:inset-0 focus-visible:after:outline-1 focus-visible:after:-outline-offset-1 focus-visible:after:outline-accent-ink"
        >
          {name}
        </Button>
      ) : (
        name
      )}
      <span className="flex min-w-0 flex-1 pl-6">{line}</span>
      {action && (
        // Over the row's link, which covers the whole row.
        <span className="relative flex shrink-0 items-center">{action}</span>
      )}
      {meta && (
        <span className="flex shrink-0 items-center gap-12">{meta}</span>
      )}
      {actions && (
        <span className="invisible relative flex shrink-0 items-center gap-6 text-muted opacity-0 transition-[opacity,visibility] duration-120 group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100 has-data-open:visible has-data-open:opacity-100">
          {actions}
        </span>
      )}
    </motion.div>
  );
}

export interface RowMetaProps {
  icon?: LucideIcon;
  /**
   * Its words, like `1/6`, `feat` or `12m`. Without any, it is an empty cell
   * its column's width, so the columns after it stay in line.
   */
  children?: string | number | null;
  /** Its words are code, like a task's type. */
  mono?: boolean;
  /** It reads as done, like every work item finished. */
  done?: boolean;
  /** What it counts, for assistive tech, like `work items`. */
  label?: string;
  /** Its column's width in pixels, so the rows' meta lines up, right-aligned. */
  width?: number;
  /** In its column, at the left instead, as counts with an icon are. */
  align?: 'start';
}

/** One faint piece of a row's meta, like `1/6` work items or `12m`. */
export function RowMeta({
  icon,
  children,
  mono,
  done,
  label,
  width,
  align,
}: RowMetaProps) {
  if (children === undefined || children === null || children === '') {
    if (width === undefined) return null;
    return <span aria-hidden className="shrink-0" style={{width}} />;
  }
  return (
    <span
      aria-label={label === undefined ? undefined : `${children} ${label}`}
      style={width === undefined ? undefined : {width}}
      className={cn(
        'flex items-center gap-6 text-small',
        width !== undefined && 'shrink-0',
        width !== undefined && align === undefined && 'justify-end',
        done ? 'text-done' : 'text-faint',
        mono && 'font-mono',
      )}
    >
      {icon && <Icon icon={icon} size={12} className="text-faint" />}
      {/* A count ticks to its new number (React Bits' Count Up). */}
      {typeof children === 'number' ? <Count value={children} /> : children}
    </span>
  );
}

export interface RowActionProps {
  /** Its mark before its word, like rotate-ccw for Restore. */
  icon: LucideIcon;
  children: string;
  onClick: () => unknown;
  /** Its column's width in pixels, so the rows' meta lines up, right-aligned. */
  width?: number;
}

/** A row's lasting action, small and muted with its mark, like a cancelled task's Restore. */
export function RowAction({icon, children, onClick, width}: RowActionProps) {
  return (
    <Button
      onClick={onClick}
      style={width === undefined ? undefined : {width}}
      className="inline-flex shrink-0 cursor-default items-center justify-end gap-6 text-small text-muted outline-none transition-colors duration-120 hover:text-fg-soft focus-visible:outline-1 focus-visible:outline-accent-ink"
    >
      <Icon icon={icon} size={12} />
      {children}
    </Button>
  );
}
