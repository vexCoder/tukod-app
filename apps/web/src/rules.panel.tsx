import {useState, type FormEvent} from 'react';
import type {Rule} from './api';

export interface RuleDraft {
  text: string;
  why: string;
}

export function RulesPanel({
  rules,
  onAdd,
  onUpdate,
  onRemove,
}: {
  rules: Rule[];
  onAdd: (rule: RuleDraft) => Promise<boolean>;
  onUpdate: (id: string, rule: RuleDraft) => Promise<boolean>;
  onRemove: (id: string) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState<string | null>(null);

  return (
    <section aria-label="Rules">
      <h2>Rules</h2>
      {rules.length === 0 && <p>No rules yet.</p>}
      <ol>
        {rules.map(rule =>
          editing === rule.id ? (
            <li key={rule.id}>
              <RuleForm
                name="Edit rule"
                rule={rule}
                onSave={async draft => {
                  const saved = await onUpdate(rule.id, draft);
                  if (saved) setEditing(null);
                  return saved;
                }}
                onCancel={() => setEditing(null)}
              />
            </li>
          ) : (
            <li key={rule.id}>
              <strong>{rule.text}</strong>
              {rule.why && <span>{rule.why}</span>}
              <span className="actions">
                <button type="button" onClick={() => setEditing(rule.id)}>
                  Edit
                </button>
                <button type="button" onClick={() => void onRemove(rule.id)}>
                  Remove
                </button>
              </span>
            </li>
          ),
        )}
      </ol>
      <RuleForm name="Add rule" onSave={onAdd} />
    </section>
  );
}

function RuleForm({
  name,
  rule = {text: '', why: ''},
  onSave,
  onCancel,
}: {
  name: string;
  rule?: RuleDraft;
  onSave: (rule: RuleDraft) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const [draft, setDraft] = useState<RuleDraft>({
    text: rule.text,
    why: rule.why,
  });

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if ((await onSave(draft)) && !onCancel) setDraft({text: '', why: ''});
  }

  return (
    <form className="row-form" aria-label={name} onSubmit={e => void submit(e)}>
      <label>
        Text
        <input
          value={draft.text}
          onChange={e => setDraft({...draft, text: e.target.value})}
        />
      </label>
      <label>
        Why
        <input
          value={draft.why}
          onChange={e => setDraft({...draft, why: e.target.value})}
        />
      </label>
      <div className="actions">
        <button type="submit">{onCancel ? 'Save' : 'Add'}</button>
        {onCancel && (
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
