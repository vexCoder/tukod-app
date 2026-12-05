import {Button as Base} from '@ui-sdk/react/button';
import {LoaderCircle, type LucideIcon} from 'lucide-react';
import type {ReactNode} from 'react';
import ClickSpark from '../../bits/ClickSpark';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';
import {Key} from '../marks/Key';

/** primary: the one main action of a place. plain: the others. danger: one that destroys. outline: a quieter destructive one. */
export type ButtonKind = 'primary' | 'plain' | 'danger' | 'outline';

export interface ButtonProps {
  children: ReactNode;
  kind?: ButtonKind;
  /** The key that presses it, shown faint inside, like `Enter` or `Esc`. */
  keyHint?: string;
  icon?: LucideIcon;
  disabled?: boolean;
  type?: 'button' | 'submit';
  /** Return a Promise to keep it pending, ignoring presses, until it settles. */
  onClick?: () => unknown;
  className?: string;
}

// A filled button's hover lays bg-hover over its colour; the light accent's
// darkens instead.
const overlay =
  'hover:bg-[image:linear-gradient(var(--color-hover),var(--color-hover))]';
const darken = 'hover:bg-[image:linear-gradient(#0000001a,#0000001a)]';
const KINDS: Record<ButtonKind, string> = {
  primary: cn(
    'bg-accent font-semibold text-on-accent focus-visible:outline-muted',
    darken,
  ),
  plain: 'bg-control text-fg-soft hover:bg-chip',
  danger: cn('bg-failed font-semibold text-on-accent', overlay),
  outline: 'border border-failed/40 text-failed hover:bg-failed/8',
};
const KEYS: Record<ButtonKind, string> = {
  primary: 'text-on-accent/65',
  plain: 'text-faint',
  danger: 'text-on-accent/65',
  outline: 'text-failed/65',
};

/** A button's look, for a part that acts as one, like a dialog's Cancel. */
export function buttonClass(kind: ButtonKind = 'plain'): string {
  return cn(
    'inline-flex h-control cursor-default items-center gap-8 px-12 text-body outline-none select-none',
    'transition-[background-color,color,opacity,scale] duration-120 motion-safe:active:scale-98 motion-safe:active:duration-80',
    'focus-visible:outline-1 focus-visible:outline-accent-ink data-disabled:opacity-40 data-pending:opacity-70',
    KINDS[kind],
  );
}

/** The key hint's colour inside a button of this kind. */
export function keyClass(kind: ButtonKind = 'plain'): string {
  return KEYS[kind];
}

/** A square button with its label, an optional icon, and the key that presses it. */
export function Button({
  children,
  kind = 'plain',
  keyHint,
  icon,
  disabled,
  type = 'button',
  onClick,
  className,
}: ButtonProps) {
  return (
    <Base
      type={type}
      disabled={disabled}
      onClick={onClick}
      aria-keyshortcuts={keyHint}
      className={cn(
        buttonClass(kind),
        kind === 'primary' && 'relative',
        className,
      )}
    >
      {/* React Bits' Click Spark: the main action of a place sparks when pressed. */}
      {kind === 'primary' && <ClickSpark />}
      {icon && <Icon icon={icon} size={14} />}
      {children}
      {/* Quick actions finish before it shows, so they never flicker. */}
      <Icon
        icon={LoaderCircle}
        size={12}
        className="hidden animate-spin in-data-pending:inline-block in-data-pending:animate-[fade-in_120ms_300ms_both,spin_1000ms_linear_infinite]"
      />
      {keyHint && (
        <Key aria-hidden className={KEYS[kind]}>
          {keyHint}
        </Key>
      )}
    </Base>
  );
}
