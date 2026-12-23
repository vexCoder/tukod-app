import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from '@ui-sdk/react/alert-dialog';
import {TriangleAlert} from 'lucide-react';
import type {ReactNode} from 'react';
import {cn} from '../../utils/cn';
import {
  Button,
  buttonClass,
  type ButtonKind,
  keyClass,
} from '../actions/Button';
import {Icon} from '../base/Icon';
import {Key} from '../marks/Key';
import {DIVIDER, FOOTER, PANEL, SCRIM} from './Dialog';

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The question, like `Remove TUK-9?`. */
  title: string;
  /** What happens, and what can't be undone. */
  children: ReactNode;
  /** What would be lost, under what happens: an orange triangle before it. */
  warning?: ReactNode;
  /** What stays as it is, fainter, in a paragraph under what happens. */
  keeps?: ReactNode;
  /** A last faint line under them, like who is stopped first. */
  note?: ReactNode;
  /** At the start of the footer, like another way out: `Cancel it instead`. */
  aside?: ReactNode;
  /** The answer that keeps things as they are, like `Keep it`. Esc. */
  cancelLabel: string;
  /** The answer that goes ahead, like `Remove task`. Enter. */
  confirmLabel: string;
  confirmKind?: Extract<ButtonKind, 'primary' | 'danger'>;
  /** Runs on the agreeing answer. The dialog stays open while its Promise runs. */
  onConfirm: () => unknown;
  className?: string;
}

/** A question that needs an answer before going on, like removing a task. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  children,
  warning,
  keeps,
  note,
  aside,
  cancelLabel,
  confirmLabel,
  confirmKind = 'danger',
  onConfirm,
  className,
}: ConfirmDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={next => onOpenChange(next)}>
      <AlertDialogBackdrop className={SCRIM} />
      <AlertDialogContent
        // The agreeing answer, so Enter gives it, as its hint says.
        initialFocus="[data-confirm] button"
        className={cn(PANEL, 'w-460', className)}
      >
        <div className="flex items-center px-24 py-14">
          <AlertDialogTitle className="text-heading font-semibold text-fg">
            {title}
          </AlertDialogTitle>
        </div>
        <div className={DIVIDER} />
        <AlertDialogDescription
          render={<div />}
          className="flex flex-col gap-16 px-24 pt-20 pb-24 text-body leading-[1.5]"
        >
          <p className="text-muted">{children}</p>
          {warning && (
            <div className="flex items-start gap-8 text-fg-soft">
              <Icon
                icon={TriangleAlert}
                className="mt-3 shrink-0 text-needs-you"
              />
              <p>{warning}</p>
            </div>
          )}
          {keeps && <p className="text-faint">{keeps}</p>}
          {note && (
            <div className="flex items-center gap-8 text-faint">{note}</div>
          )}
        </AlertDialogDescription>
        <div className={DIVIDER} />
        <div className={FOOTER}>
          {aside}
          <span className="flex-1" />
          <AlertDialogClose
            aria-keyshortcuts="Escape"
            className={buttonClass('plain')}
          >
            {cancelLabel}
            <Key aria-hidden className={keyClass('plain')}>
              Esc
            </Key>
          </AlertDialogClose>
          <span data-confirm className="contents">
            <Button kind={confirmKind} keyHint="Enter" onClick={onConfirm}>
              {confirmLabel}
            </Button>
          </span>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
