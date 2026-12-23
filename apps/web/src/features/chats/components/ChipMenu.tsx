import {cn, GlidePill, Icon} from '@tukod/ui';
import {Check, ChevronDown, TriangleAlert} from 'lucide-react';
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';

const ITEMS = '[role^="menuitem"]:not([aria-disabled="true"])';

export interface ChipMenuProps {
  /** What it sets, like `Model`: with the value, the chip's name for screen readers. */
  label: string;
  /** What it is set to, like `Opus`. */
  value: string;
  /** What it shows instead, where the value alone wouldn't say what it is. */
  shown?: string;
  /** It follows Settings rather than being picked for the chat: it reads quieter. */
  quiet?: boolean;
  /** Its value is no longer offered: an orange warning before it. */
  warn?: boolean;
  /** Its label never truncates, as the coding agent's doesn't. */
  whole?: boolean;
  /** Wider than the menu's own 232, like the coding agent's 248. */
  width?: number;
  className?: string;
  /** The menu's rows; `close` shuts it, as picking a value does. */
  children: (close: () => void) => ReactNode;
}

/**
 * A chip in the composer's bottom line (handover §8): its value and a
 * chevron, opening a menu above it, left edges lined up, 4 above. The menu
 * lights the row pointed at with React Bits' gliding highlight. It
 * is the browser's own popover, so it sits over the whole window, shuts on
 * Esc or a click elsewhere, and scrolls when long.
 */
export function ChipMenu({
  label,
  value,
  shown = value,
  quiet,
  warn,
  whole,
  width = 232,
  className,
  children,
}: ChipMenuProps) {
  const id = useId();
  const name = `--chip-${id.replace(/[^\w-]/g, '')}`;
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const at = menu.current;
    if (!at) return;
    const toggled = (event: Event) => {
      const opened = (event as ToggleEvent).newState === 'open';
      setOpen(opened);
      // Opened, the picked row takes the focus, or the first.
      if (opened) {
        const rows = [...at.querySelectorAll<HTMLElement>(ITEMS)];
        (
          rows.find(r => r.getAttribute('aria-checked') === 'true') ?? rows[0]
        )?.focus();
      }
    };
    at.addEventListener('toggle', toggled);
    return () => at.removeEventListener('toggle', toggled);
  }, []);

  const close = () => menu.current?.hidePopover();

  function keydown(event: KeyboardEvent<HTMLDivElement>): void {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(ITEMS)];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const next = {
      ArrowDown: (at + 1) % rows.length,
      ArrowUp: (at - 1 + rows.length) % rows.length,
      Home: 0,
      End: rows.length - 1,
    }[event.key]!;
    rows[next]?.focus();
  }

  return (
    <>
      <button
        type="button"
        popoverTarget={`${name}-menu`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${label}: ${value}`}
        title={value}
        style={{anchorName: name} as CSSProperties}
        className={cn(
          'flex h-24 min-w-0 cursor-default items-center gap-4 px-6 text-small outline-none transition-colors duration-120 hover:bg-hover focus-visible:outline-1 focus-visible:outline-accent-ink',
          open ? 'bg-hover text-fg' : quiet ? 'text-muted' : 'text-fg-soft',
          whole && 'shrink-0',
          className,
        )}
      >
        {warn && (
          <Icon icon={TriangleAlert} size={12} className="text-needs-you" />
        )}
        <span
          key={shown}
          className={cn(
            'transition-[opacity,filter] duration-180 starting:opacity-60 motion-safe:starting:blur-[2px]',
            !whole && 'max-w-112 truncate',
          )}
        >
          {shown}
        </span>
        <Icon
          icon={ChevronDown}
          size={12}
          className={cn(
            'text-faint transition-[rotate] duration-180 motion-reduce:transition-none',
            open && 'rotate-180',
          )}
        />
      </button>
      <div
        ref={menu}
        id={`${name}-menu`}
        popover="auto"
        role="menu"
        aria-label={label}
        onKeyDown={keydown}
        style={
          {
            positionAnchor: name,
            // Above the chip, from its left edge; below when there's no room.
            positionArea: 'top span-right',
            positionTryFallbacks: 'flip-block',
            width,
          } as CSSProperties
        }
        className="inset-auto m-0 my-4 max-h-[min(480px,70vh)] flex-col border border-edge bg-raised isolate p-4 text-fg-soft shadow-dialog transition-[opacity,translate] duration-180 ease-out open:flex starting:open:opacity-0 motion-safe:starting:open:translate-y-4"
      >
        <GlidePill rows={ITEMS} />
        {children(close)}
      </div>
    </>
  );
}

/** The menu's head, faint, like `Model · read from Claude Code`. */
export function MenuHead({children}: {children: ReactNode}) {
  return (
    <p className="shrink-0 px-10 pt-6 pb-4 text-caption text-faint">
      {children}
    </p>
  );
}

/** A line between the menu's parts. */
export function MenuLine() {
  return <hr aria-hidden className="my-4 h-1 shrink-0 border-0 bg-edge" />;
}

/** The menu's last words, faint, like `Applies from your next message.` */
export function MenuFoot({children}: {children: ReactNode}) {
  return (
    <p className="shrink-0 px-10 pt-4 pb-6 text-small leading-[1.4] text-faint">
      {children}
    </p>
  );
}

/** The menu's values, scrolling when there are many. */
export function MenuList({children}: {children: ReactNode}) {
  return (
    <div role="group" className="flex min-h-0 flex-col overflow-y-auto">
      {children}
    </div>
  );
}

export interface MenuChoiceProps {
  label: string;
  /** Faint after it, like `Opus, from Settings`. */
  note?: ReactNode;
  /** Before it, like a bot. */
  icon?: ReactNode;
  checked: boolean;
  /** Why it can't be picked; it shows faint, and can't be. */
  disabled?: boolean;
  onPick: () => void;
}

/** One value to pick, with a check on the picked one. */
export function MenuChoice({
  label,
  note,
  icon,
  checked,
  disabled,
  onPick,
}: MenuChoiceProps) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={checked}
      aria-disabled={disabled || undefined}
      tabIndex={-1}
      onClick={() => {
        if (!disabled) onPick();
      }}
      className={cn(
        'flex min-h-28 shrink-0 cursor-default items-center gap-8 px-10 text-left text-body outline-none',
        disabled ? 'text-faint' : 'text-fg-soft',
        checked && !disabled && 'text-fg',
      )}
    >
      {icon}
      <span className="min-w-0 truncate">{label}</span>
      {note !== undefined && (
        <span className="min-w-0 truncate text-small text-faint">{note}</span>
      )}
      <span className="flex-1" />
      {checked && <Icon icon={Check} size={12} className="text-accent-ink" />}
    </button>
  );
}
