import {
  Dialog as Base,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from '@ui-sdk/react/dialog';
import {type FormEvent, type ReactNode, useState} from 'react';
import {cn} from '../../utils/cn';
import {
  Button,
  buttonClass,
  type ButtonKind,
  keyClass,
} from '../actions/Button';
import {Key} from '../marks/Key';

/** The parts every dialog shares: the scrim, and the panel over it. */
export const SCRIM =
  'fixed inset-0 bg-scrim transition-opacity duration-260 ease-out data-ending-style:opacity-0 data-ending-style:duration-120 data-ending-style:ease-in data-starting-style:opacity-0';
export const PANEL =
  'fixed top-1/2 left-1/2 flex max-h-[calc(100vh-64px)] -translate-x-1/2 -translate-y-1/2 flex-col border border-edge bg-raised shadow-dialog outline-none transition-[opacity,translate] duration-260 ease-out data-starting-style:opacity-0 motion-safe:data-starting-style:translate-y-[calc(-50%+6px)] data-ending-style:opacity-0 data-ending-style:duration-120 data-ending-style:ease-in';
export const DIVIDER = 'h-1 shrink-0 bg-chip';
export const FOOTER = 'flex shrink-0 items-center gap-8 bg-sunken px-24 py-12';

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** The dialog's fields. */
  children: ReactNode;
  /** Faint at the start of the footer, like what the result will be called. */
  note?: ReactNode;
  /** The main button, like `Add project`. Enter presses it. */
  confirmLabel: string;
  confirmKind?: Extract<ButtonKind, 'primary' | 'danger'>;
  /** Runs on Enter or the main button. While its Promise runs, it can't run again. */
  onConfirm: () => unknown;
  /** Stops the main button, like while a field is empty. */
  confirmDisabled?: boolean;
  cancelLabel?: string;
  className?: string;
}

/**
 * A focused task over the page: a title, its fields, and a darker footer with
 * Cancel (Esc) and the main button (Enter).
 */
export function Dialog({
  open,
  onOpenChange,
  title,
  children,
  note,
  confirmLabel,
  confirmKind = 'primary',
  onConfirm,
  confirmDisabled,
  cancelLabel = 'Cancel',
  className,
}: DialogProps) {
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
    <Base open={open} onOpenChange={next => onOpenChange(next)}>
      <DialogBackdrop className={SCRIM} />
      <DialogContent className={cn(PANEL, 'w-dialog', className)}>
        <form
          onSubmit={event => void submit(event)}
          className="flex min-h-0 flex-col"
        >
          <div className="flex shrink-0 items-center px-24 py-14">
            <DialogTitle className="text-heading font-semibold text-fg">
              {title}
            </DialogTitle>
          </div>
          <div className={DIVIDER} />
          <div className="flex min-h-0 flex-col gap-16 overflow-y-auto px-24 pt-20 pb-24">
            {children}
          </div>
          <div className={DIVIDER} />
          <div className={FOOTER}>
            {note && <span className="text-small text-faint">{note}</span>}
            <span className="flex-1" />
            <DialogClose
              aria-keyshortcuts="Escape"
              className={buttonClass('plain')}
            >
              {cancelLabel}
              <Key aria-hidden className={keyClass('plain')}>
                Esc
              </Key>
            </DialogClose>
            <Button
              type="submit"
              kind={confirmKind}
              keyHint="Enter"
              disabled={busy || confirmDisabled}
            >
              {confirmLabel}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Base>
  );
}
