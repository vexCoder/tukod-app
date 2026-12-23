import {Button} from '@ui-sdk/react/button';
import {type LucideIcon, Minus, Plus} from 'lucide-react';
import type {KeyboardEvent} from 'react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';

export interface StepperProps {
  /** What it sets, like `Code size`. */
  label: string;
  value: number;
  min: number;
  max: number;
  onValueChange: (value: number) => void;
  className?: string;
}

/** A small number between − and +, one at a time; ↑ and ↓ step it too. */
export function Stepper({
  label,
  value,
  min,
  max,
  onValueChange,
  className,
}: StepperProps) {
  const step = (by: number) => {
    const next = Math.min(max, Math.max(min, value + by));
    if (next !== value) onValueChange(next);
  };
  const keys = (event: KeyboardEvent) => {
    const by = event.key === 'ArrowUp' ? 1 : event.key === 'ArrowDown' ? -1 : 0;
    if (by === 0) return;
    event.preventDefault();
    step(by);
  };
  const button = (icon: LucideIcon, name: string, by: number, end: number) => (
    <Button
      aria-label={name}
      title={name}
      disabled={value === end}
      onClick={() => step(by)}
      className="flex size-24 cursor-default items-center justify-center bg-control text-muted outline-none transition-colors duration-120 hover:text-fg focus-visible:outline-1 focus-visible:outline-accent-ink data-disabled:opacity-40"
    >
      <Icon icon={icon} size={12} />
    </Button>
  );
  return (
    <div
      role="group"
      aria-label={label}
      onKeyDown={keys}
      className={cn('flex shrink-0 items-center gap-8', className)}
    >
      {button(Minus, 'Smaller', -1, min)}
      <output className="w-22 text-center text-body text-fg tabular-nums">
        {value}
      </output>
      {button(Plus, 'Larger', 1, max)}
    </div>
  );
}
