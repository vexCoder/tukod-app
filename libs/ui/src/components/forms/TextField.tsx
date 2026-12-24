import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from '@ui-sdk/react/field';
import {Input} from '@ui-sdk/react/input';
import {Textarea} from '@ui-sdk/react/textarea';
import {CircleX, Lock} from 'lucide-react';
import {type KeyboardEvent, type ReactNode, useRef} from 'react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';
import {useTagging} from '../chat/use-tagging';

/** The value's type: a path, key or branch is mono and a size smaller. */
function valueClass(mono: boolean | undefined): string {
  return mono ? 'font-mono text-small' : 'text-body';
}

/** Enter saves, as in a field of one line; Shift+Enter starts a new one. */
function saveOnEnter(event: KeyboardEvent<HTMLTextAreaElement>): void {
  if (event.key !== 'Enter' || event.shiftKey) return;
  event.preventDefault();
  event.currentTarget.form?.requestSubmit();
}

export interface TextFieldProps {
  label: string;
  /** Names it for screen readers only, with no caption over it, as where what is around it says what it is for. */
  hideLabel?: boolean;
  value: string;
  onValueChange: (value: string) => void;
  placeholder?: string;
  /** Faint under the field, like what it is for. */
  hint?: string;
  /** Why the value was refused, in red under it. */
  error?: string | null;
  /** The value is a path, a key or a branch. */
  mono?: boolean;
  /** Takes several lines, like a description. */
  multiline?: boolean;
  /**
   * Several lines in a sunken box with a border, as an agent's role, rather
   * than over a line. Only with `multiline`.
   */
  boxed?: boolean;
  /** A `#` in it lists the tasks around it to tag. Only with `multiline`. */
  tags?: boolean;
  /**
   * Enter saves its form, and Shift+Enter starts a line; it is as tall as
   * what is in it. Only with `multiline`.
   */
  enterSaves?: boolean;
  /** Beside the field, like Choose… for a folder. */
  action?: ReactNode;
  name?: string;
  required?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  className?: string;
}

/**
 * A text field: its label faint above, unless hidden, a line under it that
 * turns the accent while you type, and a hint or the reason it was refused
 * below.
 */
export function TextField({
  label,
  hideLabel,
  value,
  onValueChange,
  placeholder,
  hint,
  error,
  mono,
  multiline,
  boxed,
  tags = false,
  enterSaves = false,
  action,
  name,
  required,
  disabled,
  autoFocus,
  className,
}: TextFieldProps) {
  const box = Boolean(multiline && boxed);
  const area = useRef<HTMLTextAreaElement>(null);
  const naming = useTagging({area, value, onValueChange, off: !tags});
  const control = cn(
    'w-full min-w-0 text-fg outline-none placeholder:text-faint',
    box
      ? 'field-sizing-content min-h-60 border bg-sunken px-12 py-10 leading-[1.5] transition-colors duration-120 focus:border-accent-ink'
      : 'border-b bg-transparent pt-4 pb-6',
    valueClass(mono),
    error ? 'border-failed motion-safe:animate-shake' : 'border-edge',
  );
  const props = {
    value,
    onValueChange: (next: string) => onValueChange(next),
    placeholder,
    required,
    autoFocus,
    className: control,
  };
  return (
    <Field
      name={name}
      invalid={Boolean(error)}
      disabled={disabled}
      className={cn('flex flex-col gap-4', className)}
    >
      <FieldLabel
        className={cn('text-caption text-faint', hideLabel && 'sr-only')}
      >
        {label}
      </FieldLabel>
      <div className="flex items-end gap-14">
        <div
          // The caret moving in the field reaches here from it.
          onSelect={naming.onSelect}
          className="relative min-w-0 flex-1"
        >
          {multiline ? (
            <Textarea
              {...props}
              {...naming.aria}
              ref={area}
              rows={enterSaves ? 1 : 3}
              onValueChange={naming.onType}
              onBlur={naming.onBlur}
              onKeyDown={event => {
                if (!naming.onKeyDown(event) && enterSaves) saveOnEnter(event);
              }}
              className={cn(
                control,
                'peer block resize-none',
                enterSaves && 'field-sizing-content',
              )}
            />
          ) : (
            <Input {...props} className={cn(control, 'peer')} />
          )}
          {naming.deck}
          {/* The accent line, drawn from the left while you type. */}
          {!box && (
            <span
              aria-hidden
              data-focus-line
              className={cn(
                'pointer-events-none absolute right-0 bottom-0 left-0 h-1 origin-left scale-x-0 bg-accent transition-[scale] duration-120',
                !error && 'peer-focus:scale-x-100',
              )}
            />
          )}
        </div>
        {action}
      </div>
      {hint && !error && (
        <FieldDescription className="text-small text-faint">
          {hint}
        </FieldDescription>
      )}
      {error && (
        <FieldError
          match
          role="alert"
          className="flex items-center gap-6 text-small text-failed transition duration-180 starting:opacity-0 motion-safe:starting:-translate-y-1"
        >
          <Icon icon={CircleX} size={12} />
          {error}
        </FieldError>
      )}
    </Field>
  );
}

export interface LockedFieldProps {
  label: string;
  value: string;
  /** Why it can't change, faint under it. */
  hint?: string;
  mono?: boolean;
  className?: string;
}

/** A field whose value is set and can't change, like a project's key. */
export function LockedField({
  label,
  value,
  hint,
  mono,
  className,
}: LockedFieldProps) {
  return (
    <Field className={cn('flex flex-col gap-4', className)}>
      <FieldLabel className="text-caption text-faint">{label}</FieldLabel>
      <div className="flex items-center gap-8 pt-4 pb-6">
        <Input
          readOnly
          value={value}
          className={cn(
            'min-w-0 flex-1 bg-transparent text-muted outline-none',
            valueClass(mono),
          )}
        />
        <Icon icon={Lock} size={12} className="text-faint" />
      </div>
      {hint && (
        <FieldDescription className="text-small text-faint">
          {hint}
        </FieldDescription>
      )}
    </Field>
  );
}
