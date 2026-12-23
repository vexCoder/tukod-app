import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control';
import type {LucideIcon} from 'lucide-react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: LucideIcon;
  /** It can't be picked now: faint. */
  disabled?: boolean;
  /** Said while it is hovered, like why it can't be picked. */
  title?: string;
}

export interface SegmentedProps<T extends string> {
  /** What is picked, like `Type`. Its name, and shown faint above unless hidden. */
  label: string;
  hideLabel?: boolean;
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onValueChange: (value: T) => void;
  /** The options are names in code, like a task's types. */
  mono?: boolean;
  className?: string;
}

/** One of a few options, side by side in one outline; the picked one is lit. */
export function Segmented<T extends string>({
  label,
  hideLabel,
  options,
  value,
  onValueChange,
  mono,
  className,
}: SegmentedProps<T>) {
  const control = (
    <SegmentedControl
      aria-label={label}
      value={value}
      onValueChange={next => {
        const picked = options.find(o => o.value === next);
        if (picked) onValueChange(picked.value);
      }}
      className="relative isolate inline-flex self-start border border-edge"
    >
      <SegmentedControlIndicator className="absolute top-(--segmented-control-indicator-top) left-(--segmented-control-indicator-left) -z-1 h-(--segmented-control-indicator-height) w-(--segmented-control-indicator-width) bg-hover transition-[left,width] duration-180 ease-out" />
      {options.map(option => (
        <SegmentedControlItem
          key={option.value}
          value={option.value}
          disabled={option.disabled}
          title={option.title}
          className={cn(
            'inline-flex cursor-default items-center gap-6 px-12 py-6 text-small text-muted outline-none',
            'hover:text-fg-soft focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-accent-ink',
            'transition-colors duration-120 data-checked:text-fg data-disabled:opacity-40',
            mono && 'font-mono',
          )}
        >
          {option.icon && <Icon icon={option.icon} />}
          {option.label}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
  if (hideLabel) return <div className={className}>{control}</div>;
  return (
    <div className={cn('flex flex-col gap-6', className)}>
      <span aria-hidden className="text-caption text-faint">
        {label}
      </span>
      {control}
    </div>
  );
}
