import {Button} from '@ui-sdk/react/button';
import type {LucideIcon} from 'lucide-react';
import {motion} from 'motion/react';
import {type ComponentProps, useState} from 'react';
import {DURATION, EASE_IN, SPRING} from '../../utils/motion';
import {cn} from '../../utils/cn';
import {ContextMenu, type MenuAction} from '../actions/ActionMenu';
import {Icon} from '../base/Icon';

type Render = ComponentProps<typeof Button>['render'];

/** What a project's agents are doing, as a dot on its badge. */
export type RailActivity = 'working' | 'needs-you';

const SLOT =
  'relative flex h-rail-slot w-full shrink-0 cursor-default items-center justify-center outline-none';
const BADGE =
  'flex size-rail-badge items-center justify-center rounded-full group-focus-visible:outline-1 group-focus-visible:outline-offset-2 group-focus-visible:outline-accent-ink';

export interface RailProjectProps {
  /** Its key, like `TUK`, on the badge. */
  projectKey: string;
  /** Its name, like `tukod`: the slot's name. */
  name: string;
  /** It is the project shown now. */
  open?: boolean;
  activity?: RailActivity;
  onOpen?: () => unknown;
  /** Opens it as another element, like a router's link. */
  render?: Render;
  /**
   * Its menu, from a right-click or Shift+F10 on it, like Edit project and
   * Remove project…: it opens 4 right of the rail, level with the badge.
   */
  actions?: readonly MenuAction[];
}

/**
 * A project in the rail: a round badge with its key, lit while it is open.
 * Inside an AnimatePresence, it shrinks out as it goes, and the slots below
 * close the gap.
 */
export function RailProject({
  projectKey,
  name,
  open,
  activity,
  onOpen,
  render,
  actions,
}: RailProjectProps) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const label =
    activity === 'working'
      ? `${name}, working`
      : activity === 'needs-you'
        ? `${name}, needs you`
        : name;
  const badge = (
    <Button
      ref={setSlot}
      aria-label={label}
      aria-current={open ? 'page' : undefined}
      onClick={onOpen}
      render={render}
      className={cn('group', SLOT)}
    >
      {open && (
        <motion.span
          layoutId="rail-open"
          transition={SPRING}
          aria-hidden
          className="absolute left-0 h-20 w-2 bg-fg"
        />
      )}
      <span
        className={cn(
          BADGE,
          'relative font-mono text-small font-semibold',
          open
            ? 'bg-accent text-on-accent'
            : 'border border-edge bg-raised text-muted group-hover:text-fg-soft',
          // Its menu open, it is a chip ringed in the control line.
          'group-data-open/menu:border group-data-open/menu:border-control-line group-data-open/menu:bg-chip group-data-open/menu:text-fg-soft',
        )}
      >
        {projectKey}
        {activity && (
          <span
            data-activity={activity}
            className={cn(
              'absolute -right-1 -bottom-1 size-9 rounded-full border-2 border-app',
              activity === 'working'
                ? 'animate-breathe bg-working'
                : 'animate-pulse-once bg-needs-you',
            )}
          />
        )}
      </span>
    </Button>
  );
  return (
    <motion.div
      exit={{
        opacity: 0,
        scale: 0.5,
        height: 0,
        transition: {duration: DURATION.base, ease: EASE_IN},
      }}
      transition={SPRING}
      className="w-full shrink-0"
    >
      {actions && actions.length > 0 ? (
        // 4 right of the rail, past its 1px line; level with the badge's top.
        <ContextMenu
          actions={actions}
          anchor={slot}
          side="right"
          align="start"
          sideOffset={5}
          alignOffset={8}
          className="group/menu w-full"
        >
          {badge}
        </ContextMenu>
      ) : (
        badge
      )}
    </motion.div>
  );
}

export interface RailButtonProps {
  icon: LucideIcon;
  /** What it does or opens, like `Add project` or `Settings`. */
  label: string;
  /** What it opens is shown now. */
  open?: boolean;
  onClick?: () => unknown;
  render?: Render;
}

/** An icon in the rail, like Add project, Workflows or Settings. */
export function RailButton({
  icon,
  label,
  open,
  onClick,
  render,
}: RailButtonProps) {
  return (
    <Button
      aria-label={label}
      aria-current={open ? 'page' : undefined}
      onClick={onClick}
      render={render}
      className={cn('group', SLOT)}
    >
      <span
        className={cn(
          BADGE,
          open ? 'bg-hover text-fg' : 'text-muted group-hover:text-fg-soft',
        )}
      >
        <Icon icon={icon} size={16} />
      </span>
    </Button>
  );
}
