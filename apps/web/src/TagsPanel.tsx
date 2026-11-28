import {useState, type FormEvent} from 'react';
import type {Tag} from './api';

export function TagsPanel({
  tags,
  onAdd,
  onRename,
  onRemove,
}: {
  tags: Tag[];
  onAdd: (name: string) => Promise<boolean>;
  onRename: (id: string, name: string) => Promise<boolean>;
  onRemove: (id: string) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState<string | null>(null);

  return (
    <section aria-label="Tags">
      <h2>Tags</h2>
      {tags.length === 0 && <p>No tags yet.</p>}
      <ul>
        {tags.map(tag =>
          editing === tag.id ? (
            <li key={tag.id}>
              <TagForm
                name="Rename tag"
                tagName={tag.name}
                onSave={async name => {
                  const saved = await onRename(tag.id, name);
                  if (saved) setEditing(null);
                  return saved;
                }}
                onCancel={() => setEditing(null)}
              />
            </li>
          ) : (
            <li key={tag.id}>
              <strong>{tag.name}</strong>
              <span className="actions">
                <button type="button" onClick={() => setEditing(tag.id)}>
                  Rename
                </button>
                <button type="button" onClick={() => void onRemove(tag.id)}>
                  Remove
                </button>
              </span>
            </li>
          ),
        )}
      </ul>
      <TagForm name="Add tag" onSave={onAdd} />
    </section>
  );
}

function TagForm({
  name,
  tagName = '',
  onSave,
  onCancel,
}: {
  name: string;
  tagName?: string;
  onSave: (name: string) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const [draft, setDraft] = useState(tagName);

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if ((await onSave(draft)) && !onCancel) setDraft('');
  }

  return (
    <form className="row-form" aria-label={name} onSubmit={e => void submit(e)}>
      <label>
        Name
        <input value={draft} onChange={e => setDraft(e.target.value)} />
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
