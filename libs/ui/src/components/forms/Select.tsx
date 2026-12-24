import {Field, FieldDescription, FieldLabel} from '@ui-sdk/react/field';
import {
  Select as Base,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectTrigger,
} from '@ui-sdk/react/select';
import {Check, ChevronDown} from 'lucide-react';
import type {ReactNode} from 'react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';

export interface SelectOption {
  value: string;
  label: string;
  /** Before its label, like a workflow's column marks. */
  before?: ReactNode;
}

export interface SelectProps {
  label: string;
  options: readonly SelectOption[];
  value: string | null;
  onValueChange: (value: string) => void;
  /** Faint under the field, like what picking it does. */
  hint?: string;
  placeholder?: string;
  /**
   * Only what is picked, small and muted with a chevron, as in a section's
   * head, like All sessions ▾. Its label names it for screen readers.
   */
  quiet?: boolean;
  /** What is picked is code, like a task's type: in the code font and the accent. Only with `quiet`. */
  mono?: boolean;
  /** In an outline, in a row that says its label already: that names it for screen readers. */
  boxed?: boolean;
  /** Nothing is picked and something must be: its underline turns red. */
  invalid?: boolean;
  name?: string;
  className?: string;
}

/** A field that opens a list to pick one from; quiet, a section head's picker. */
export function Select({
  label,
  options,
  value,
  onValueChange,
  hint,
  placeholder = 'Pick one',
  quiet,
  mono,
  boxed,
  invalid,
  name,
  className,
}: SelectProps) {
  const picked = options.find(o => o.value === value);
  return (
    <Field name={name} className={cn('flex flex-col gap-4', className)}>
      {!quiet && !boxed && (
        <FieldLabel className="text-caption text-faint">{label}</FieldLabel>
      )}
      <Base
        value={value}
        onValueChange={next => {
          if (typeof next === 'string') onValueChange(next);
        }}
        items={options.map(o => ({value: o.value, label: o.label}))}
      >
        <SelectTrigger
          aria-label={quiet || boxed ? label : undefined}
          className={cn(
            'flex cursor-default items-center text-left outline-none',
            quiet
              ? cn(
                  'gap-6 self-end text-small transition-colors duration-120 hover:text-fg-soft focus-visible:text-fg data-open:text-fg-soft',
                  mono ? 'font-mono text-accent-ink' : 'text-muted',
                )
              : cn(
                  'w-full gap-8 text-body text-fg',
                  boxed ? 'h-control border px-10' : 'border-b pt-4 pb-6',
                  'focus-visible:border-accent-ink data-open:border-accent-ink',
                  invalid ? 'border-failed' : 'border-edge',
                ),
          )}
        >
          {picked?.before}
          <span className={cn(!quiet && 'flex-1', !picked && 'text-faint')}>
            {picked?.label ?? placeholder}
          </span>
          <Icon icon={ChevronDown} size={12} className="text-faint" />
        </SelectTrigger>
        <SelectContent className="min-w-(--anchor-width) border border-edge bg-raised p-4 shadow-dialog outline-none origin-(--transform-origin) transition-[opacity,scale] duration-180 ease-out data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0 data-ending-style:duration-120 data-ending-style:ease-in">
          {options.map(option => (
            <SelectItem
              key={option.value}
              value={option.value}
              className="flex h-28 cursor-default items-center gap-8 px-8 text-body text-fg-soft outline-none data-highlighted:bg-hover data-selected:text-fg"
            >
              {option.before}
              <span className="flex-1">{option.label}</span>
              <SelectItemIndicator className="inline-flex text-accent-ink">
                <Icon icon={Check} size={12} />
              </SelectItemIndicator>
            </SelectItem>
          ))}
        </SelectContent>
      </Base>
      {hint && (
        <FieldDescription className="text-small text-faint">
          {hint}
        </FieldDescription>
      )}
    </Field>
  );
}
