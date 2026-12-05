import {Button} from '@ui-sdk/react/button';
import {Toggle} from '@ui-sdk/react/toggle';
import {LoaderCircle, type LucideIcon} from 'lucide-react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';

/**
 * plain: like minimise. accent: one that starts something, like Start or +.
 * close: closes the window, red while hovered.
 */
export type WindowCellTone = 'plain' | 'accent' | 'close';

const TONE: Record<WindowCellTone, string> = {
  plain: 'text-muted hover:bg-hover',
  accent: 'text-accent-ink hover:bg-hover',
  close: 'text-muted hover:bg-failed hover:text-on-accent',
};

const CELL =
  'inline-flex h-bar w-window-cell shrink-0 cursor-default items-center justify-center transition-colors duration-120 outline-none focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-accent-ink data-disabled:opacity-40';

export interface WindowCellProps {
  icon: LucideIcon;
  /** What it does, like `Start` or `Close`: its name, since it shows only an icon. */
  label: string;
  tone?: WindowCellTone;
  onClick?: () => unknown;
  disabled?: boolean;
  className?: string;
}

/** A button in the window bar, 46 × 36, showing only its icon. */
export function WindowCell({
  icon,
  label,
  tone = 'plain',
  onClick,
  disabled,
  className,
}: WindowCellProps) {
  return (
    <Button
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className={cn(CELL, TONE[tone], className)}
    >
      <Icon icon={icon} size={16} className="in-data-pending:hidden" />
      <Icon
        icon={LoaderCircle}
        size={16}
        className="hidden animate-spin in-data-pending:inline-block"
      />
    </Button>
  );
}

export interface WindowToggleProps {
  icon: LucideIcon;
  /** What it shows, like `Chat`. It stays the same pressed or not. */
  label: string;
  pressed: boolean;
  onPressedChange: (pressed: boolean) => void;
  className?: string;
}

/** A window bar cell that stays pressed while what it shows is open, like the chat. */
export function WindowToggle({
  icon,
  label,
  pressed,
  onPressedChange,
  className,
}: WindowToggleProps) {
  return (
    <Toggle
      aria-label={label}
      pressed={pressed}
      onPressedChange={next => onPressedChange(next)}
      className={cn(
        CELL,
        'text-muted hover:bg-hover data-pressed:bg-hover data-pressed:text-fg',
        className,
      )}
    >
      <Icon icon={icon} size={16} />
    </Toggle>
  );
}
