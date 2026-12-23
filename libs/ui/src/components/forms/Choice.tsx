import {
  Checkbox as BaseCheckbox,
  CheckboxIndicator,
} from '@ui-sdk/react/checkbox';
import {Radio, RadioGroup, RadioIndicator} from '@ui-sdk/react/radio';
import {Check} from 'lucide-react';
import type {ReactNode} from 'react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';

/** The square both kinds share, outlined until picked. */
const BOX =
  'mt-2 inline-flex size-14 shrink-0 cursor-default items-center justify-center border border-control-line outline-none focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent-ink data-checked:border-accent-ink';

const ROW = 'flex cursor-default items-start gap-10 text-body';

/** An option's words: its label, and a line saying more, under it. */
function Words({
  label,
  description,
}: {
  label: ReactNode;
  description?: ReactNode;
}) {
  return (
    <span className="flex flex-col gap-2">
      <span className="text-fg-soft group-has-data-checked:text-fg">
        {label}
      </span>
      {description && (
        <span className="text-small text-muted">{description}</span>
      )}
    </span>
  );
}

export interface CheckboxProps {
  children: ReactNode;
  /** A line saying more, under it. */
  description?: ReactNode;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
}

/** An option ticked on its own, like one of a question's when any can be picked. Ticked, it fills with the accent. */
export function Checkbox({
  children,
  description,
  checked,
  onCheckedChange,
  disabled,
  className,
}: CheckboxProps) {
  return (
    <label className={cn('group', ROW, className)}>
      <BaseCheckbox
        checked={checked}
        onCheckedChange={next => onCheckedChange(next === true)}
        disabled={disabled}
        className={cn(BOX, 'data-checked:bg-accent')}
      >
        <CheckboxIndicator className="inline-flex text-on-accent transition-[scale] duration-80 motion-safe:starting:scale-50">
          <Icon icon={Check} size={12} />
        </CheckboxIndicator>
      </BaseCheckbox>
      <Words label={children} description={description} />
    </label>
  );
}

export interface RadioOption {
  value: string;
  label: ReactNode;
  /** A line saying more, under it. */
  description?: ReactNode;
}

export interface RadioOptionsProps {
  /** What is being picked: the group's name. */
  label: string;
  options: readonly RadioOption[];
  value: string | null;
  onValueChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
}

/** Options to pick one of, like a question's when only one can be picked. Picked, it holds an accent square. */
export function RadioOptions({
  label,
  options,
  value,
  onValueChange,
  disabled,
  className,
}: RadioOptionsProps) {
  return (
    <RadioGroup
      aria-label={label}
      value={value}
      onValueChange={next => {
        if (typeof next === 'string') onValueChange(next);
      }}
      disabled={disabled}
      className={cn('flex flex-col gap-6', className)}
    >
      {options.map(option => (
        <label key={option.value} className={cn('group py-4', ROW)}>
          <Radio value={option.value} className={BOX}>
            <RadioIndicator className="size-6 bg-accent transition-[scale] duration-80 motion-safe:starting:scale-0" />
          </Radio>
          <Words label={option.label} description={option.description} />
        </label>
      ))}
    </RadioGroup>
  );
}

export interface PickOptionProps {
  children: ReactNode;
  /** A line saying more, under it. */
  description?: ReactNode;
  /** It is the one picked. */
  picked: boolean;
  onPick: () => void;
  disabled?: boolean;
}

/**
 * An option that acts as it is pressed, like a question's when only one can
 * be picked. It looks as RadioOptions do, but moving between them with the
 * keyboard picks none.
 */
export function PickOption({
  children,
  description,
  picked,
  onPick,
  disabled,
}: PickOptionProps) {
  return (
    <button
      type="button"
      aria-pressed={picked}
      disabled={disabled}
      onClick={onPick}
      className={cn(
        'group/pick py-4 text-left outline-none disabled:opacity-50',
        ROW,
      )}
    >
      <span
        aria-hidden
        className={cn(
          BOX,
          'group-hover/pick:border-accent-ink group-focus-visible/pick:outline-1 group-focus-visible/pick:outline-offset-2 group-focus-visible/pick:outline-accent-ink',
          picked && 'border-accent-ink',
        )}
      >
        {picked && <span className="size-6 bg-accent" />}
      </span>
      <span className="flex flex-col gap-2">
        <span
          className={cn(
            'group-hover/pick:text-fg',
            picked ? 'text-fg' : 'text-fg-soft',
          )}
        >
          {children}
        </span>
        {description && (
          <span className="text-small text-muted">{description}</span>
        )}
      </span>
    </button>
  );
}
