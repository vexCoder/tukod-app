import {Button} from '@ui-sdk/react/button';
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from '@ui-sdk/react/collapsible';
import {ChevronRight, type LucideIcon} from 'lucide-react';
import {motion} from 'motion/react';
import type {ComponentProps, ReactNode} from 'react';
import {cn} from '../../utils/cn';
import {GLIDE} from '../../utils/motion';
import {ContextMenu, type MenuAction, MoreMenu} from '../actions/ActionMenu';
import {Icon} from '../base/Icon';
import {Count} from '../marks/Count';

type Render = ComponentProps<typeof Button>['render'];

const ROW =
  'flex h-sidebar-item w-full min-w-0 cursor-default items-center px-20 text-left text-body transition-colors duration-120 outline-none hover:bg-hover focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-accent-ink';

export interface SidebarItemProps {
  icon: LucideIcon;
  label: string;
  /** How many there are, faint at the end, like a project's chats. */
  count?: number;
  /** It is the page shown now: it takes the hover fill. */
  open?: boolean;
  /** One of a task's pages, under the task. */
  nested?: boolean;
  onOpen?: () => unknown;
  /** Opens it as another element, like a router's link. */
  render?: Render;
  /** What can be done to it: a … in place of its count while it is hovered, and its right-click. */
  actions?: readonly MenuAction[];
}

/** A page in the sidebar, 28 high. */
export function SidebarItem({
  icon,
  label,
  count,
  open,
  nested,
  onOpen,
  render,
  actions,
}: SidebarItemProps) {
  const item = (
    <Button
      aria-label={count === undefined ? undefined : `${label}, ${count}`}
      aria-current={open ? 'page' : undefined}
      onClick={onOpen}
      render={render}
      className={cn(
        ROW,
        'relative isolate gap-10',
        nested && 'pl-40',
        open ? 'text-fg' : 'text-fg-soft',
      )}
    >
      {open && (
        <motion.span
          layoutId="sidebar-open"
          transition={GLIDE}
          aria-hidden
          data-open-fill
          className="absolute inset-0 -z-1 bg-hover"
        />
      )}
      <Icon icon={icon} size={16} className="text-muted" />
      <span className="flex-1 truncate">{label}</span>
      {count !== undefined && (
        <Count
          value={count}
          className={cn(
            'text-small text-faint',
            actions &&
              'group-hover/item:invisible group-has-data-open/item:invisible group-has-[[aria-haspopup]:focus-visible]/item:invisible',
          )}
        />
      )}
    </Button>
  );
  if (!actions) return item;
  return (
    <ContextMenu actions={actions} className="group/item relative">
      {item}
      <MoreMenu
        label={`${label}'s actions`}
        actions={actions}
        small
        className="absolute top-3 right-14 opacity-0 group-hover/item:opacity-100 focus-visible:opacity-100 data-open:opacity-100"
      />
    </ContextMenu>
  );
}

export interface SidebarSectionProps {
  /** Its heading, like `Project`. */
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
}

/** A heading in the sidebar that opens and closes the pages under it. */
export function SidebarSection({
  title,
  children,
  defaultOpen = true,
}: SidebarSectionProps) {
  return (
    <Collapsible
      defaultOpen={defaultOpen}
      data-sidebar-section=""
      className="flex flex-col gap-1"
    >
      <CollapsibleTrigger className="group flex cursor-default items-center gap-4 px-20 pt-14 pb-4 text-small font-semibold text-faint outline-none hover:text-muted focus-visible:text-fg-soft">
        {title}
        <Icon
          icon={ChevronRight}
          size={12}
          className="transition-transform duration-120 group-data-open:rotate-90"
        />
      </CollapsibleTrigger>
      <CollapsiblePanel className="flex flex-col gap-1 h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-180 ease-out data-ending-style:h-0 data-ending-style:duration-120 data-ending-style:ease-in data-starting-style:h-0">
        {children}
      </CollapsiblePanel>
    </Collapsible>
  );
}

export interface SidebarTaskProps {
  /** Its key, like `TUK-12`. */
  taskKey: string;
  title: string;
  /** Its pages, like its Plan and Board, shown while it is open. */
  children: ReactNode;
  defaultOpen?: boolean;
  /** It is cancelled, listed only while one of its pages is open: faint. */
  faint?: boolean;
}

/** A task in the sidebar, opening to its pages. */
export function SidebarTask({
  taskKey,
  title,
  children,
  defaultOpen,
  faint,
}: SidebarTaskProps) {
  return (
    <Collapsible defaultOpen={defaultOpen} className="flex flex-col gap-1">
      <CollapsibleTrigger
        aria-label={`${taskKey} ${title}`}
        className={cn(
          'group gap-8',
          faint ? 'text-faint' : 'text-fg-soft',
          ROW,
        )}
      >
        <span className="shrink-0 font-mono text-small text-faint">
          {taskKey}
        </span>
        <span className="flex-1 truncate">{title}</span>
        <Icon
          icon={ChevronRight}
          size={12}
          className="text-faint transition-transform duration-120 group-data-open:rotate-90"
        />
      </CollapsibleTrigger>
      <CollapsiblePanel className="flex flex-col gap-1 h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-180 ease-out data-ending-style:h-0 data-ending-style:duration-120 data-ending-style:ease-in data-starting-style:h-0">
        {children}
      </CollapsiblePanel>
    </Collapsible>
  );
}
