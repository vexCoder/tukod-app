import {Button} from '@ui-sdk/react/button';
import type {LucideIcon} from 'lucide-react';
import {cn} from '../../utils/cn';
import {Icon, type IconSize} from '../base/Icon';

export interface IconButtonProps {
  icon: LucideIcon;
  /** What it does, like `Remove W:\docs`: its name, since it shows only an icon. */
  label: string;
  size?: IconSize;
  /** Return a Promise to keep it pending, ignoring presses, until it settles. */
  onClick?: () => unknown;
  disabled?: boolean;
  className?: string;
}

/** A bare icon that does one thing, like a row's edit or remove. Muted until hovered. */
export function IconButton({
  icon,
  label,
  size = 12,
  onClick,
  disabled,
  className,
}: IconButtonProps) {
  return (
    <Button
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'inline-flex cursor-default items-center justify-center text-muted outline-none transition-colors duration-120 hover:text-fg-soft focus-visible:text-fg data-disabled:opacity-40',
        className,
      )}
    >
      <Icon icon={icon} size={size} />
    </Button>
  );
}
