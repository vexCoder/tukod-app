import {cn} from '@tukod/ui';

export interface ToggleProps {
  /** What it turns on and off, for screen readers. */
  label: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
}

/**
 * A square switch, 28×16 (handover §8): on, the accent with its knob at the
 * right; off, an outline with a faint knob at the left.
 */
export function Toggle({
  label,
  checked,
  onCheckedChange,
  disabled,
  className,
}: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        'relative inline-flex h-16 w-28 shrink-0 cursor-default items-center px-2 outline-none transition-colors duration-120 focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent-ink disabled:opacity-50',
        checked
          ? 'justify-end bg-accent'
          : 'justify-start border border-control-line',
        className,
      )}
    >
      <span
        aria-hidden
        className={cn('size-10', checked ? 'bg-on-accent' : 'bg-faint')}
      />
    </button>
  );
}
