import {ConfirmDialog, Dialog, TextField} from '@tukod/ui';
import {useState} from 'react';
import {messageOf} from '@/lib/api';

export interface NameDialogProps {
  /** Its title, like `New workflow`. */
  title: string;
  /** Its main button, like `Add workflow`. */
  confirmLabel: string;
  /** The name it starts with. */
  initial?: string;
  /** Saves the name. A refusal shows under the field, and the dialog stays. */
  onSave: (name: string) => Promise<unknown>;
  onClose: () => void;
}

/** Asks for a workflow's name: to make one, rename one, or save a board as one. */
export function NameDialog({
  title,
  confirmLabel,
  initial = '',
  onSave,
  onClose,
}: NameDialogProps) {
  const [name, setName] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) onClose();
      }}
      title={title}
      confirmLabel={confirmLabel}
      onConfirm={async () => {
        setError(null);
        try {
          await onSave(name);
          onClose();
        } catch (e) {
          setError(messageOf(e));
        }
      }}
    >
      <TextField
        label="Name"
        value={name}
        onValueChange={setName}
        placeholder="Review heavy"
        error={error}
        autoFocus
      />
    </Dialog>
  );
}

export interface RemoveWorkflowDialogProps {
  name: string;
  onRemove: () => Promise<unknown>;
  onClose: () => void;
}

/** Asks before a saved workflow goes. The boards made from it keep their copies. */
export function RemoveWorkflowDialog({
  name,
  onRemove,
  onClose,
}: RemoveWorkflowDialogProps) {
  const [error, setError] = useState<string | null>(null);
  return (
    <ConfirmDialog
      open
      onOpenChange={open => {
        if (!open) onClose();
      }}
      title={`Remove ${name}?`}
      cancelLabel="Keep it"
      confirmLabel="Remove workflow"
      onConfirm={async () => {
        setError(null);
        try {
          await onRemove();
        } catch (e) {
          setError(messageOf(e));
        }
      }}
    >
      Its columns, agents and nodes go with it. Task boards made from it keep
      their own copies.
      {error && (
        <span role="alert" className="mt-8 block text-small text-failed">
          {error}
        </span>
      )}
    </ConfirmDialog>
  );
}
