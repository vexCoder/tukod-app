import {TextField} from '@tukod/ui';
import {useState} from 'react';
import {messageOf} from '@/lib/api';

export interface NameFieldProps {
  value: string;
  /** Saves the name typed. A refusal shows under it. */
  onSave: (name: string) => Promise<unknown>;
  autoFocus?: boolean;
}

/** A column's or transition's name, typed in place and saved when you leave it or press Enter. */
export function NameField({value, onSave, autoFocus}: NameFieldProps) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string | null>(null);

  async function commit(): Promise<void> {
    if (draft.trim() === value) return;
    setError(null);
    try {
      await onSave(draft);
      setDraft(draft.trim());
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <form
      onSubmit={event => {
        event.preventDefault();
        void commit();
      }}
      onBlur={() => void commit()}
    >
      <TextField
        label="Name"
        value={draft}
        onValueChange={setDraft}
        error={error}
        autoFocus={autoFocus}
      />
    </form>
  );
}
