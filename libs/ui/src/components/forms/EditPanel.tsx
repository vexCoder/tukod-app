import {Input} from '@ui-sdk/react/input';
import {type FormEvent, type ReactNode, useState} from 'react';
import {cn} from '../../utils/cn';
import {TextAction} from '../actions/TextAction';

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
  /** Its name, like `Edit the task`. */
  label?: string;
  className?: string;
}

/** Something opened in place to edit: its fields on a raised panel, then a hint, Cancel and Save. */
export function EditPanel({
  children,
  hint,
  confirmLabel = 'Save',
  onConfirm,
  onCancel,
  confirmDisabled,
  label,
  className,
}: EditPanelProps) {
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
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
      onKeyDown={event => {
        if (event.key === 'Escape' && !event.defaultPrevented) {
          event.preventDefault();
          onCancel();
        }
      }}
      className={cn('flex flex-col gap-12 bg-raised px-14 py-12', className)}
    >
      {children}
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
  autoFocus?: boolean;
  className?: string;
}

/** A big title typed in place, like a task's or a work item's. */
export function TitleInput({
  label,
  value,
  onValueChange,
  placeholder,
  autoFocus,
  className,
}: TitleInputProps) {
  return (
    <Input
      aria-label={label}
      value={value}
      onValueChange={next => onValueChange(next)}
      placeholder={placeholder}
      autoFocus={autoFocus}
      className={cn(
        'w-full border-b border-edge bg-transparent pb-6 text-display font-semibold text-fg outline-none placeholder:text-faint focus:border-accent',
        className,
      )}
    />
  );
}
