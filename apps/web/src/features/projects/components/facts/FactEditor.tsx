import {ListEditor, TextField} from '@tukod/ui';
import {useState} from 'react';
import {type Fact, messageOf, type Label} from '@/lib/api';
import {useSaveFact} from '../../api/facts';
import {
  newFactKey,
  refusedField,
  sectionNamed,
  sectionOf,
} from '../../utils/facts/sections';
import {LabelsField} from './LabelsField';

export interface FactEditorProps {
  projectId: string;
  /** The fact edited; none to add one. */
  fact?: Fact;
  /**
   * The section a new fact is added to, like `rule`: left blank, its key
   * is made from its label, like `rule.never-call-xero`.
   */
  section?: string;
  /** The project's facts, whose keys a new key can't take. */
  facts: readonly Fact[];
  labels: readonly Label[];
  /** Its fields line up past a row's icon, as rows under a band do. */
  indent?: boolean;
  /** Saved or given up: it closes. */
  onDone: () => void;
  /** Saved, as it was kept, just before it closes. */
  onSaved?: (fact: Fact) => void;
}

type Refusal = {field: 'key' | 'label' | null; message: string};

/**
 * A fact opened in place: its label and key, its value, and its labels. Its
 * icon follows the section its key is in.
 */
export function FactEditor({
  projectId,
  fact,
  section: addingTo,
  facts,
  labels,
  indent,
  onDone,
  onSaved,
}: FactEditorProps) {
  const save = useSaveFact(projectId);
  const [label, setLabel] = useState(fact?.label ?? '');
  const [key, setKey] = useState(fact?.key ?? '');
  const [value, setValue] = useState(fact?.value ?? '');
  const [labelIds, setLabelIds] = useState(fact?.labelIds ?? []);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  // The key a new fact in a section gets while its own is left blank.
  const made =
    fact === undefined && addingTo !== undefined
      ? newFactKey(
          addingTo,
          label,
          facts.map(f => f.key),
        )
      : undefined;
  const keyOf = () => key.trim() || made || '';
  const section = sectionNamed(sectionOf(keyOf()));
  const errorOn = (field: Refusal['field']) =>
    refusal?.field === field ? refusal.message : null;

  async function confirm(): Promise<void> {
    const newKey = keyOf();
    if (newKey !== fact?.key && facts.some(f => f.key === newKey)) {
      setRefusal({
        field: 'key',
        message: `Another fact has the key "${newKey}".`,
      });
      return;
    }
    try {
      const kept = await save({key: newKey, label, value, labelIds}, fact?.key);
      onSaved?.(kept);
      onDone();
    } catch (error) {
      const message = messageOf(error);
      setRefusal({field: refusedField(message), message});
    }
  }

  return (
    <ListEditor
      icon={section.icon}
      indent={indent}
      hint="Every agent here reads it from its next turn"
      confirmLabel={fact ? 'Save' : 'Add'}
      onConfirm={confirm}
      onCancel={onDone}
    >
      <div className="flex items-end gap-16">
        <TextField
          label="Name"
          value={label}
          onValueChange={setLabel}
          error={errorOn('label')}
          autoFocus={fact === undefined}
          className="flex-1"
        />
        <TextField
          label="Key"
          value={key}
          onValueChange={setKey}
          placeholder={made ?? 'section.name'}
          error={errorOn('key')}
          mono
          className="w-180"
        />
      </div>
      {/* Editing one, it is its value that most often changes. */}
      <TextField
        label="Value"
        value={value}
        onValueChange={setValue}
        autoFocus={fact !== undefined}
      />
      <LabelsField
        labels={labels}
        value={labelIds}
        onValueChange={setLabelIds}
      />
      {refusal?.field === null && (
        <p role="alert" className="text-small text-failed">
          {refusal.message}
        </p>
      )}
    </ListEditor>
  );
}
