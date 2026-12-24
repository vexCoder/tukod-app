import {Field, FieldError} from '@ui-sdk/react/field';
import {Input} from '@ui-sdk/react/input';
import {CircleX} from 'lucide-react';
import {type FormEvent, type ReactNode, useState} from 'react';
import {cn} from '../../utils/cn';
import {cancelOnEscape} from '../../utils/escape';
import {TextAction} from '../actions/TextAction';
import {Icon} from '../base/Icon';

/** How a refusal shows: red, with its mark, fading down into place. */
export const REFUSAL =
  'flex items-center gap-6 text-small text-failed transition duration-180 starting:opacity-0 motion-safe:starting:-translate-y-1';

/** Why something was refused, in red, read out as it comes. */
export function Refusal({children}: {children: ReactNode}) {
  return (
    <p role="alert" className={REFUSAL}>
      <Icon icon={CircleX} size={12} />
      {children}
    </p>
  );
}

export interface EditPanelProps {
  /** Its fields. */
  children: ReactNode;
  /** What saving does, faint before the actions, like who reads the change. */
  hint?: string;
  /** Its main action, like `Save` or `Ask`. Enter. */
  confirmLabel?: string;
  /** Runs on Enter or the main action. While its Promise runs, it can't run again. */
  onConfirm: () => unknown;
  /** Runs on Cancel or Esc. */
  onCancel: () => void;
  confirmDisabled?: boolean;
  /** Why saving was refused, in red between its fields and its actions. */
  error?: string | null;
  /** Its name, like `Edit the task`. */
  label?: string;
  className?: string;
}

/**
 * Something opened in place to edit: its fields on a raised panel, then why
 * saving was refused, if it was, then a hint, Cancel and Save.
 */
export function EditPanel({
  children,
  hint,
  confirmLabel = 'Save',
  onConfirm,
  onCancel,
  confirmDisabled,
  error,
  label,
  className,
}: EditPanelProps) {
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (busy || confirmDisabled) return;
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      aria-label={label}
      onSubmit={event => void submit(event)}
      onKeyDown={cancelOnEscape(onCancel)}
      className={cn('flex flex-col gap-12 bg-raised px-14 py-12', className)}
    >
      {children}
      {error && <Refusal>{error}</Refusal>}
      <div className="flex items-center gap-14">
        {hint && <span className="text-caption text-faint">{hint}</span>}
        <span className="flex-1" />
        <button
          type="button"
          onClick={onCancel}
          className="cursor-default text-small text-muted outline-none hover:text-fg-soft focus-visible:text-fg"
        >
          Cancel
        </button>
        <TextAction type="submit" disabled={busy || confirmDisabled}>
          {confirmLabel}
        </TextAction>
      </div>
    </form>
  );
}

export interface TitleInputProps {
  /** What it names, like `Title`. */
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  placeholder?: string;
  /** Why the title was refused, in red under it. */
  error?: string | null;
  autoFocus?: boolean;
  className?: string;
}

/**
 * A big title typed in place, like a task's or a work item's: a line under
 * it that the accent draws over while you type, as a text field's does, and
 * the reason it was refused below.
 */
export function TitleInput({
  label,
  value,
  onValueChange,
  placeholder,
  error,
  autoFocus,
  className,
}: TitleInputProps) {
  return (
    <Field
      invalid={Boolean(error)}
      className={cn('flex flex-col gap-4', className)}
    >
      <div className="relative">
        <Input
          aria-label={label}
          value={value}
          onValueChange={next => onValueChange(next)}
          placeholder={placeholder}
          autoFocus={autoFocus}
          className={cn(
            'peer w-full border-b bg-transparent pb-6 text-display font-semibold text-fg outline-none placeholder:text-faint',
            error ? 'border-failed motion-safe:animate-shake' : 'border-edge',
          )}
        />
        {/* The accent line, drawn from the left while you type. */}
        <span
          aria-hidden
          data-focus-line
          className={cn(
            'pointer-events-none absolute right-0 bottom-0 left-0 h-1 origin-left scale-x-0 bg-accent transition-[scale] duration-120',
            !error && 'peer-focus:scale-x-100',
          )}
        />
      </div>
      {error && (
        <FieldError match role="alert" className={REFUSAL}>
          <Icon icon={CircleX} size={12} />
          {error}
        </FieldError>
      )}
    </Field>
  );
}
