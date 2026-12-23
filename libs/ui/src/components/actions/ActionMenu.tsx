import {
  createMenuController,
  Menu,
  MenuContent,
  MenuContextTrigger,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from '@ui-sdk/react/menu';
import {ChevronRight, Ellipsis, type LucideIcon} from 'lucide-react';
import {Fragment, type ReactNode, useState} from 'react';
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
  /** It can't be done now: faint, and picking it does nothing. */
  disabled?: boolean;
  onSelect: () => void;
}

// It scales out from what opened it (base) and closes a step quicker (fast).
const LIST =
  'border border-edge bg-raised p-4 outline-none origin-(--transform-origin) transition-[opacity,scale] duration-180 ease-out data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0 data-ending-style:duration-120 data-ending-style:ease-in';
const ITEM =
  'flex h-28 cursor-default items-center gap-8 px-10 text-body outline-none transition-colors duration-120 data-highlighted:bg-hover data-disabled:opacity-40';

/** The menu's entries, one row each; one that loses something is red, under a line. */
function Entries({actions}: {actions: readonly MenuAction[]}) {
  return actions.map((action, at) => (
    <Fragment key={action.label}>
      {action.danger && at > 0 && <MenuLine />}
      <MenuEntry action={action} />
    </Fragment>
  ));
}

/** One action's row in a menu drawn by hand, as a `ContextMenu`'s `menu` is. */
export function MenuEntry({action}: {action: MenuAction}) {
  return (
    <MenuItem
      value={action.label}
      destructive={action.danger}
      disabled={action.disabled}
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
  );
}

/** A line between a menu's sections. */
export function MenuLine() {
  return <MenuSeparator className="my-4 h-1 bg-edge" />;
}

/** Some of a menu's rows under a faint title, like Agents. */
export function MenuSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <MenuGroup>
      <MenuGroupLabel className="px-10 pt-6 pb-4 text-caption text-faint">
        {title}
      </MenuGroupLabel>
      {children}
    </MenuGroup>
  );
}

export interface MenuRowProps {
  /** Before its name: an agent's logo, or a column's mark. */
  icon: ReactNode;
  children: string;
  /** At its right, how it is now, like `stopped by you`. */
  status?: string;
  /** failed: in red. needs-you: in orange. working: in amber. Faint without one. */
  tone?: 'failed' | 'needs-you' | 'working' | 'quiet';
  /** What picking it does, as a mark at its end, like a stop; none if nothing. */
  end?: LucideIcon;
  /** What picking it does, in words, like `Stop Build`: its tooltip. */
  does?: string;
  /** Without one it only says how it is: it can't be picked, and isn't faint. */
  onSelect?: () => void;
}

const STATUS = {
  failed: 'text-failed',
  'needs-you': 'text-needs-you',
  working: 'text-working',
  quiet: 'text-faint',
} as const;

/** A row about something, like an agent: its mark, its name and how it is, and what picking the row does. */
export function MenuRow({
  icon,
  children,
  status,
  tone = 'quiet',
  end,
  does,
  onSelect,
}: MenuRowProps) {
  return (
    <MenuItem
      value={children}
      disabled={onSelect === undefined}
      onSelect={() => onSelect?.()}
      title={does ?? status}
      className={cn(ITEM, 'text-fg-soft data-disabled:opacity-100')}
    >
      {icon}
      <span className="max-w-[60%] flex-1 shrink-0 truncate">{children}</span>
      {status && (
        <span
          className={cn(
            'min-w-0 flex-1 truncate text-right text-small tabular-nums',
            STATUS[tone],
          )}
        >
          {status}
        </span>
      )}
      {end && <Icon icon={end} size={12} className="fill-current text-fg" />}
    </MenuItem>
  );
}

/** A row that opens more rows beside it, like Move to. */
export function MenuMore({
  icon,
  label,
  children,
}: {
  icon: LucideIcon;
  label: string;
  /** Its rows. */
  children: ReactNode;
}) {
  return (
    <MenuSub>
      <MenuSubTrigger className={cn(ITEM, 'text-fg-soft data-open:bg-hover')}>
        <Icon icon={icon} size={14} className="text-muted" />
        <span className="flex-1">{label}</span>
        <Icon icon={ChevronRight} size={12} className="text-faint" />
      </MenuSubTrigger>
      <MenuSubContent className={cn(LIST, 'max-w-232 min-w-150')}>
        {children}
      </MenuSubContent>
    </MenuSub>
  );
}

export interface MoreMenuProps {
  /** What its actions are for, like `TUK-12's actions`: its name, since it shows only `…`. */
  label: string;
  actions: readonly MenuAction[];
  /** 22 square with a 14 `…`, as in a row of a dropdown list. */
  small?: boolean;
  className?: string;
}

/**
 * A `…` button, 28 square (or 22, small), that opens a menu of actions 4 below it, their
 * right edges in line. It fills while hovered, and while its menu is open,
 * when its `…` brightens too.
 */
export function MoreMenu({label, actions, small, className}: MoreMenuProps) {
  return (
    <Menu>
      <MenuTrigger
        aria-label={label}
        className={cn(
          'relative inline-flex shrink-0 cursor-default items-center justify-center text-muted outline-none transition-colors duration-120 hover:bg-hover focus-visible:outline-1 focus-visible:outline-accent-ink data-open:bg-hover data-open:text-fg',
          small ? 'size-22' : 'size-28',
          className,
        )}
      >
        <Icon icon={Ellipsis} size={small ? 14 : 16} />
      </MenuTrigger>
      <MenuContent align="end" sideOffset={4} className={cn(LIST, 'w-208')}>
        <Entries actions={actions} />
      </MenuContent>
    </Menu>
  );
}

export interface ContextMenuProps {
  actions?: readonly MenuAction[];
  /**
   * Its rows drawn by hand, wider, in place of `actions`, like a task's:
   * sections of rows with a line between. It is there only while the menu is
   * open.
   */
  menu?: ReactNode;
  /** What a right-click, a long press or Shift+F10 on it opens the menu over. */
  children: ReactNode;
  /**
   * Where the menu opens instead of at the pointer: beside this element,
   * on `side`, lined up by `align`, `sideOffset` and `alignOffset` from it.
   */
  anchor?: Element | null;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  sideOffset?: number;
  alignOffset?: number;
  /** On what it holds, which has `data-open` while its menu is. */
  className?: string;
}

/**
 * Opens a menu of actions where it is right-clicked, as a desktop app does,
 * or beside the element given.
 */
export function ContextMenu({
  actions = [],
  menu: rows,
  children,
  anchor,
  side,
  align,
  sideOffset,
  alignOffset,
  className,
}: ContextMenuProps) {
  const [menu] = useState(() => createMenuController());
  const [open, setOpen] = useState(false);
  const list = cn(LIST, rows === undefined ? 'w-208' : 'w-232');
  const content = rows ?? <Entries actions={actions} />;
  if (anchor === undefined) {
    return (
      <Menu>
        <MenuContextTrigger className={className}>
          {children}
        </MenuContextTrigger>
        <MenuContent className={list}>{content}</MenuContent>
      </Menu>
    );
  }
  // Opened beside its anchor, not at the pointer.
  return (
    <Menu controller={menu} onOpenChange={setOpen}>
      <div
        data-open={open ? '' : undefined}
        onContextMenu={event => {
          event.preventDefault();
          void menu.open({anchor: anchor ?? event.currentTarget});
        }}
        className={className}
      >
        {children}
      </div>
      <MenuContent
        side={side}
        align={align}
        sideOffset={sideOffset}
        alignOffset={alignOffset}
        className={list}
      >
        {content}
      </MenuContent>
    </Menu>
  );
}
