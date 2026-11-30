import {
  Menu,
  MenuContent,
  MenuContextTrigger,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from '@ui-sdk/react/menu';
import {Ellipsis, type LucideIcon} from 'lucide-react';
import {Fragment, type ReactNode} from 'react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';

/** One entry of a menu of actions, like Cancel task…. */
export interface MenuAction {
  label: string;
  /** Its mark before its label, like a pencil for Edit task. */
  icon: LucideIcon;
  /**
   * It loses something, like Remove task…: it shows in red, last, under a
   * line.
   */
  danger?: boolean;
  onSelect: () => void;
}

// It scales out from what opened it (base) and closes a step quicker (fast).
const LIST =
  'w-208 border border-edge bg-raised p-4 outline-none origin-(--transform-origin) transition-[opacity,scale] duration-180 ease-out data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0 data-ending-style:duration-120 data-ending-style:ease-in';
const ITEM =
  'flex h-28 cursor-default items-center gap-8 px-10 text-body outline-none transition-colors duration-120 data-highlighted:bg-hover';

/** The menu's entries, one row each; one that loses something is red, under a line. */
function Entries({actions}: {actions: readonly MenuAction[]}) {
  return actions.map((action, at) => (
    <Fragment key={action.label}>
      {action.danger && at > 0 && (
        <MenuSeparator className="my-4 h-1 bg-edge" />
      )}
      <MenuItem
        value={action.label}
        destructive={action.danger}
        onSelect={() => action.onSelect()}
        className={cn(ITEM, action.danger ? 'text-failed' : 'text-fg-soft')}
      >
        <Icon
          icon={action.icon}
          size={14}
          className={action.danger ? 'text-failed' : 'text-muted'}
        />
        {action.label}
      </MenuItem>
    </Fragment>
  ));
}

export interface MoreMenuProps {
  /** What its actions are for, like `TUK-12's actions`: its name, since it shows only `…`. */
  label: string;
  actions: readonly MenuAction[];
  className?: string;
}

/**
 * A `…` button, 28 square, that opens a menu of actions 4 below it, their
 * right edges in line. It fills while hovered, and while its menu is open,
 * when its `…` brightens too.
 */
export function MoreMenu({label, actions, className}: MoreMenuProps) {
  return (
    <Menu>
      <MenuTrigger
        aria-label={label}
        className={cn(
          'relative inline-flex size-28 shrink-0 cursor-default items-center justify-center text-muted outline-none transition-colors duration-120 hover:bg-hover focus-visible:outline-1 focus-visible:outline-accent data-open:bg-hover data-open:text-fg',
          className,
        )}
      >
        <Icon icon={Ellipsis} size={16} />
      </MenuTrigger>
      <MenuContent align="end" sideOffset={4} className={LIST}>
        <Entries actions={actions} />
      </MenuContent>
    </Menu>
  );
}

export interface ContextMenuProps {
  actions: readonly MenuAction[];
  /** What a right-click, a long press or Shift+F10 on it opens the menu over. */
  children: ReactNode;
  className?: string;
}

/** Opens a menu of actions where it is right-clicked, as a desktop app does. */
export function ContextMenu({actions, children, className}: ContextMenuProps) {
  return (
    <Menu>
      <MenuContextTrigger className={className}>{children}</MenuContextTrigger>
      <MenuContent className={LIST}>
        <Entries actions={actions} />
      </MenuContent>
    </Menu>
  );
}
