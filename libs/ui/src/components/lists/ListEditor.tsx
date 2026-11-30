import type {LucideIcon} from 'lucide-react';
import {type FormEvent, type ReactNode, useState} from 'react';
import {cn} from '../../utils/cn';
import {cancelOnEscape} from '../../utils/escape';
import {TextAction} from '../actions/TextAction';
import {Icon} from '../base/Icon';

export interface ListEditorProps {
  /** Before its first fields, like the kind of row. */
  icon: LucideIcon;
  /** The fields, in rows. The first sits beside the icon; the rest under it. */
  children: ReactNode;
  /** What saving does, faint before the actions. */
  hint?: string;
  /** Its main action, like `Save`, `Rename` or `Add`. Enter. */
  confirmLabel: string;
  /** Runs on Enter or the main action. While its Promise runs, it can't run again. */
  onConfirm: () => unknown;
  /** Runs on Cancel or Esc. */
  onCancel: () => void;
  confirmDisabled?: boolean;
  /** Its fields line up past a row's icon, as rows under a band do. */
  indent?: boolean;
  className?: string;
}

/** A row opened in place, to edit or add: its fields, Cancel and Save. */
export function ListEditor({
  icon,
  children,
  hint,
  confirmLabel,
  onConfirm,
  onCancel,
  confirmDisabled,
  indent,
  className,
}: ListEditorProps) {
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
      onSubmit={event => void submit(event)}
      onKeyDown={cancelOnEscape(onCancel)}
      className={cn(
        'flex flex-col gap-12 bg-raised py-12 pr-20 transition duration-180 starting:opacity-0 motion-safe:starting:-translate-y-1',
        indent ? 'pl-40' : 'pl-20',
        className,
      )}
    >
      {/* The icon sits beside the first row of fields, the rest under it. */}
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-16 gap-y-12">
        <Icon
          icon={icon}
          className="col-start-1 row-start-1 mb-8 self-end text-muted"
        />
        <div className="contents *:col-start-2">{children}</div>
      </div>
      <div className="flex items-center gap-14 pl-30">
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
