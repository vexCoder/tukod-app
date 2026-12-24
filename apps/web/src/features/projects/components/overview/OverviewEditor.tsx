import {ListEditor, TextField} from '@tukod/ui';
import {useState} from 'react';
import {type Fact, messageOf, type Label} from '@/lib/api';
import {type FactDraft, useSaveFact} from '../../api/facts';
import {
  newFactKey,
  refusedField,
  sectionNamed,
} from '../../utils/facts/sections';
import {
  editorHint,
  factIcon,
  fieldNamesOf,
} from '../../utils/overview/overview';
import {LabelsField} from '../facts/LabelsField';

export interface OverviewEditorProps {
  projectId: string;
  /** The section it is in, like `rule`. */
  section: string;
  /** The fact edited; none to add one to the section. */
  fact?: Fact;
  /** The project's facts, whose keys a new one's can't take. */
  facts: readonly Fact[];
  labels: readonly Label[];
  /** Saved or given up: it closes. */
  onDone: () => void;
}

/**
 * A fact of the overview opened in place, in its section's words: a rule
 * and why, a folder and what it is for. A new one's key is made from its
 * words, like `rule.never-call-xero`.
 */
export function OverviewEditor({
  projectId,
  section,
  fact,
  facts,
  labels,
  onDone,
}: OverviewEditorProps) {
  const save = useSaveFact(projectId);
  const names = fieldNamesOf(section);
  const [label, setLabel] = useState(fact?.label ?? '');
  const [value, setValue] = useState(fact?.value ?? '');
  const [labelIds, setLabelIds] = useState(fact?.labelIds ?? []);
  const [labelError, setLabelError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function confirm(): Promise<void> {
    setLabelError(null);
    setError(null);
    const draft: FactDraft = {
      key:
        fact?.key ??
        newFactKey(
          section,
          label,
          facts.map(f => f.key),
        ),
      label,
      value,
      labelIds,
    };
    try {
      await save(draft);
      onDone();
    } catch (e) {
      const message = messageOf(e);
      if (refusedField(message) === 'label') setLabelError(message);
      else setError(message);
    }
  }

  return (
    <ListEditor
      icon={fact ? factIcon(fact) : sectionNamed(section).icon}
      hint={editorHint(section)}
      confirmLabel={fact ? 'Save' : 'Add'}
      onConfirm={confirm}
      onCancel={onDone}
      className="py-10 pr-12 pl-12"
    >
      <TextField
        label={names.label}
        value={label}
        onValueChange={setLabel}
        error={labelError}
        mono={names.labelMono}
        autoFocus={fact === undefined}
      />
      <TextField
        label={names.value}
        value={value}
        onValueChange={setValue}
        mono={names.valueMono}
        autoFocus={fact !== undefined}
      />
      <LabelsField
        labels={labels}
        value={labelIds}
        onValueChange={setLabelIds}
      />
      {error && (
        <p role="alert" className="text-small text-failed">
          {error}
        </p>
      )}
    </ListEditor>
  );
}
