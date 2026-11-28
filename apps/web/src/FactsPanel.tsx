import {useState, type FormEvent} from 'react';
import type {Fact, Tag} from './api';

/** The part of a fact's key before the first dot, like `glance`. */
export function sectionOf(key: string): string {
  return key.split('.')[0] ?? key;
}

/** What the fact forms edit and save. */
export type FactDraft = Pick<Fact, 'key' | 'label' | 'value' | 'tagIds'>;

/**
 * Facts by section, in the order each section first appears. Rules are the
 * facts in the `rule` section.
 */
export function groupFacts(
  facts: Fact[],
): Array<{section: string; facts: Fact[]}> {
  const groups: Array<{section: string; facts: Fact[]}> = [];
  for (const fact of facts) {
    const section = sectionOf(fact.key);
    const group = groups.find(g => g.section === section);
    if (group) group.facts.push(fact);
    else groups.push({section, facts: [fact]});
  }
  return groups;
}

export function FactsPanel({
  facts,
  tags,
  onSave,
  onRemove,
}: {
  facts: Fact[];
  tags: Tag[];
  onSave: (fact: FactDraft) => Promise<boolean>;
  onRemove: (key: string) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const tagName = (id: string) => tags.find(tag => tag.id === id)?.name;

  return (
    <section aria-label="Facts">
      <h2>Facts</h2>
      {facts.length === 0 && <p>No facts yet.</p>}
      {groupFacts(facts).map(({section, facts: inSection}) => (
        <div key={section} className="group">
          <h3>{section}</h3>
          <ul aria-label={section}>
            {inSection.map(fact =>
              editing === fact.key ? (
                <li key={fact.key}>
                  <FactForm
                    name="Edit fact"
                    fact={fact}
                    tags={tags}
                    onSave={async saved => {
                      const ok = await onSave(saved);
                      if (ok) setEditing(null);
                      return ok;
                    }}
                    onCancel={() => setEditing(null)}
                  />
                </li>
              ) : (
                <li key={fact.key}>
                  <strong>{fact.label}</strong>
                  <span>{fact.value}</span>
                  <span className="tags">
                    {fact.tagIds
                      .map(id => tagName(id))
                      .filter(Boolean)
                      .join(', ')}
                  </span>
                  <span className="actions">
                    <button type="button" onClick={() => setEditing(fact.key)}>
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => void onRemove(fact.key)}
                    >
                      Remove
                    </button>
                  </span>
                </li>
              ),
            )}
          </ul>
        </div>
      ))}
      <FactForm name="Add fact" tags={tags} onSave={onSave} />
    </section>
  );
}

const empty: FactDraft = {key: '', label: '', value: '', tagIds: []};

function FactForm({
  name,
  fact = empty,
  tags,
  onSave,
  onCancel,
}: {
  name: string;
  fact?: FactDraft;
  tags: Tag[];
  onSave: (fact: FactDraft) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const [draft, setDraft] = useState<FactDraft>({
    key: fact.key,
    label: fact.label,
    value: fact.value,
    tagIds: fact.tagIds,
  });
  // Only an edit can be cancelled, and its key stays as it is.
  const editing = onCancel !== undefined;

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if ((await onSave(draft)) && !editing) setDraft(empty);
  }

  function toggleTag(id: string): void {
    setDraft(d => ({
      ...d,
      tagIds: d.tagIds.includes(id)
        ? d.tagIds.filter(t => t !== id)
        : [...d.tagIds, id],
    }));
  }

  return (
    <form className="row-form" aria-label={name} onSubmit={e => void submit(e)}>
      <label>
        Key
        <input
          value={draft.key}
          disabled={editing}
          placeholder="glance.language or rule.no-xero"
          onChange={e => setDraft({...draft, key: e.target.value})}
        />
      </label>
      <label>
        Label
        <input
          value={draft.label}
          onChange={e => setDraft({...draft, label: e.target.value})}
        />
      </label>
      <label>
        Value
        <textarea
          value={draft.value}
          onChange={e => setDraft({...draft, value: e.target.value})}
        />
      </label>
      {tags.length > 0 && (
        <fieldset>
          <legend>Tags</legend>
          {tags.map(tag => (
            <label key={tag.id} className="check">
              <input
                type="checkbox"
                checked={draft.tagIds.includes(tag.id)}
                onChange={() => toggleTag(tag.id)}
              />
              {tag.name}
            </label>
          ))}
        </fieldset>
      )}
      <div className="actions">
        <button type="submit">{editing ? 'Save' : 'Add'}</button>
        {onCancel && (
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
