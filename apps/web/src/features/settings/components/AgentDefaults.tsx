import {cn, Icon, Select, type SelectOption, TextAction} from '@tukod/ui';
import {CircleX, Lock, TriangleAlert} from 'lucide-react';
import {type FormEvent, useState} from 'react';
import {useSetAgentDefaults} from '@/api/coding-agents';
import {type CodingAgent, messageOf} from '@/lib/api';
import {
  AUTO,
  autoCompactChoices,
  autoCompactFromKey,
  autoCompactKey,
  autoCompactName,
  autoCompactOf,
  autoIdOf,
  choicesOf,
  compactsItself,
  isGone,
  nameOf,
  type Setting,
  settingsOf,
} from '@/utils/coding-agents';
import {optionsNote, settingName} from '../utils/agents';

type Defaults = CodingAgent['defaults'];

/**
 * A coding agent's defaults, opened in place (handover §8, A row (open)):
 * each setting it offers as an underline select with no Default, since
 * Settings is where Default comes from; then where its options come from;
 * then Cancel and Save, which writes only what changed.
 */
export function AgentDefaults({
  agent,
  onDone,
}: {
  agent: CodingAgent;
  onDone: () => void;
}) {
  const [draft, setDraft] = useState<Defaults>(agent.defaults);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const setDefaults = useSetAgentDefaults();
  const note = optionsNote(agent, draft);
  const set =
    <K extends keyof Defaults>(key: K) =>
    (value: Defaults[K]) =>
      setDraft(d => ({...d, [key]: value}));

  async function save(event: FormEvent): Promise<void> {
    event.preventDefault();
    const changes = Object.fromEntries(
      Object.entries(draft).filter(
        ([key, value]) => agent.defaults[key as keyof Defaults] !== value,
      ),
    );
    setError(null);
    setBusy(true);
    try {
      if (Object.keys(changes).length > 0) {
        await setDefaults.mutateAsync({agent: agent.id, ...changes});
      }
      onDone();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      aria-label={`${agent.name}'s defaults`}
      onSubmit={event => void save(event)}
      className="flex flex-col gap-14"
    >
      <div className="grid auto-cols-fr grid-flow-col gap-16 pl-28">
        {settingsOf(agent).map(setting => (
          <OptionSelect
            key={setting}
            agent={agent}
            setting={setting}
            value={draft[setting]}
            onValueChange={set(setting)}
          />
        ))}
        {compactsItself(agent.id) ? (
          <div className="flex min-w-0 flex-col gap-4">
            <span className="text-caption text-faint">Auto-compact</span>
            <span className="flex items-center gap-6 pt-4 pb-6">
              <Icon icon={Lock} size={12} className="text-faint" />
              <span className="text-body text-fg-soft">Always on</span>
              <span className="truncate text-small text-faint">
                it always compacts
              </span>
            </span>
          </div>
        ) : (
          <Select
            label="Auto-compact"
            options={autoCompactChoices(draft.autoCompact).map(c => ({
              value: autoCompactKey(c),
              label: autoCompactName(c),
            }))}
            value={autoCompactKey(autoCompactOf(undefined, draft.autoCompact))}
            onValueChange={key => set('autoCompact')(autoCompactFromKey(key))}
            className="min-w-0"
          />
        )}
      </div>
      <p
        className={cn(
          'pl-28 text-small leading-[1.45]',
          note.gone ? 'text-fg-soft' : 'text-faint',
        )}
      >
        {note.text}
      </p>
      {error && (
        <p
          role="alert"
          className="flex items-center gap-6 pl-28 text-small text-failed"
        >
          <Icon icon={CircleX} size={12} />
          {error}
        </p>
      )}
      <div className="flex items-center justify-end gap-14">
        <button
          type="button"
          onClick={onDone}
          className="cursor-default text-small text-muted outline-none hover:text-fg-soft focus-visible:text-fg"
        >
          Cancel
        </button>
        <TextAction type="submit" disabled={busy}>
          Save
        </TextAction>
      </div>
    </form>
  );
}

/**
 * What the list holds for Auto where the agent offers none of its own, kept
 * as none. No coding agent's ids start with a colon.
 */
const UNSET = ':auto';

/**
 * A mode, model or effort the agent offers, in its own words. A value it no
 * longer offers stays picked, in orange, and says so. Left to the agent, it
 * is on Auto: the agent's own Auto, or one put first when it offers none.
 */
function OptionSelect({
  agent,
  setting,
  value,
  onValueChange,
}: {
  agent: CodingAgent;
  setting: Setting;
  value: string | null;
  onValueChange: (value: string | null) => void;
}) {
  const auto = autoIdOf(agent, setting);
  const gone = isGone(agent, setting, value);
  const options: SelectOption[] = [
    ...(auto === null ? [{value: UNSET, label: AUTO}] : []),
    ...choicesOf(agent, setting).map(c => ({value: c.id, label: c.name})),
  ];
  if (gone && value !== null) {
    options.push({
      value,
      label: `${nameOf(agent, setting, value)} · no longer offered`,
      before: (
        <Icon icon={TriangleAlert} size={12} className="text-needs-you" />
      ),
    });
  }
  return (
    <Select
      label={settingName(agent, setting)}
      options={options}
      value={value ?? auto ?? UNSET}
      onValueChange={next => onValueChange(next === UNSET ? null : next)}
      className={cn(
        'min-w-0',
        gone && '[&_button]:border-needs-you [&_button>span]:text-needs-you',
      )}
    />
  );
}
