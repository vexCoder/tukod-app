import {useState} from 'react';
import {TextAction} from '../actions/TextAction';
import {Refusal} from './EditPanel';
import {Segmented} from './Segmented';
import {TextField} from './TextField';

export type EnvLoginChoice = 'leave_out' | 'local' | 'allow';

/** What was picked for a name, and what goes in its place for `local`. */
export interface EnvLoginPicked {
  name: string;
  choice: EnvLoginChoice;
  local: string | null;
}

export interface EnvLoginsProps {
  logins: ReadonlyArray<{
    name: string;
    /** The files it is in, like `api/.env`. */
    files: readonly string[];
    /** `null` until one is picked: it is left out. */
    choice: EnvLoginChoice | null;
    local: string | null;
  }>;
  /** Saves what is picked for all of them. */
  onSave: (picked: EnvLoginPicked[]) => unknown;
  /** Why it was refused. */
  error?: string | null;
}

const CHOICES = [
  {value: 'leave_out', label: 'Leave out'},
  {value: 'local', label: 'Use a local one'},
  {value: 'allow', label: 'Allow'},
] as const;

/**
 * What of a project's .env files connects to other computers, by name only,
 * and what its tasks get of each: nothing, one on this computer, or it as it
 * is. Save is there while something isn't saved, or was never picked.
 */
export function EnvLogins({logins, onSave, error}: EnvLoginsProps) {
  const [edits, setEdits] = useState<
    Readonly<Record<string, Omit<EnvLoginPicked, 'name'>>>
  >({});
  const [busy, setBusy] = useState(false);
  const picked = logins.map(({name, choice, local}): EnvLoginPicked => ({
    name,
    choice: choice ?? 'leave_out',
    local,
    ...edits[name],
  }));
  const toSave = logins.some(({choice, local}, at) => {
    const now = picked[at]!;
    return (
      choice !== now.choice ||
      (now.choice === 'local' && (local ?? '') !== (now.local ?? ''))
    );
  });
  const missing = picked.some(
    ({choice, local}) => choice === 'local' && !local?.trim(),
  );
  const edit = (at: number, change: Partial<EnvLoginPicked>) => {
    const {name, choice, local} = {...picked[at]!, ...change};
    setEdits({...edits, [name]: {choice, local}});
  };

  async function save(): Promise<void> {
    setBusy(true);
    try {
      await onSave(
        picked.map(one =>
          one.choice === 'local' ? one : {...one, local: null},
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      aria-label="These connect to other computers"
      onSubmit={event => {
        event.preventDefault();
        if (toSave && !missing && !busy) void save();
      }}
      className="flex flex-col gap-10 bg-raised px-14 py-12"
    >
      <div className="flex flex-col gap-4">
        <p className="text-body text-fg">These connect to other computers</p>
        <p className="text-small text-muted">
          Tasks get a copy of .env. Pick what each new one gets. tukod shows
          only the names.
        </p>
      </div>
      {logins.map(({name, files}, at) => {
        const {choice, local} = picked[at]!;
        return (
          <div key={name} className="flex flex-col gap-6">
            <div className="flex items-center gap-12">
              <span className="flex min-w-0 flex-1 items-baseline gap-8">
                <span className="truncate font-mono text-small text-fg-soft select-text">
                  {name}
                </span>
                <span className="truncate text-caption text-faint">
                  {files.join(', ')}
                </span>
              </span>
              <Segmented
                label={name}
                hideLabel
                options={CHOICES}
                value={choice}
                onValueChange={next => edit(at, {choice: next})}
                className="shrink-0"
              />
            </div>
            {choice === 'local' && (
              <TextField
                label={`${name} on this computer`}
                hideLabel
                mono
                value={local ?? ''}
                onValueChange={next => edit(at, {local: next})}
                placeholder="Its address here, like postgres://localhost:5432/app"
              />
            )}
          </div>
        );
      })}
      {error && <Refusal>{error}</Refusal>}
      {toSave && (
        <div className="flex justify-end pt-2">
          <TextAction type="submit" disabled={missing || busy}>
            Save
          </TextAction>
        </div>
      )}
    </form>
  );
}
