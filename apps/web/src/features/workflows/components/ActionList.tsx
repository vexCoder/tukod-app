import {
  EditPanel,
  IconButton,
  InspectorField,
  RadioOptions,
  TextAction,
  TextField,
} from '@tukod/ui';
import {X} from 'lucide-react';
import {useState} from 'react';
import {SlideIn, SlideList} from '@/components/motion/SlideIn';
import {messageOf, type WorkflowAction} from '@/lib/api';
import {
  ACTIONS,
  actionOf,
  actionText,
  actionTypesFor,
  fieldsOf,
  FILL_INS,
  type ActionField,
  type ActionPlace,
  type ActionType,
} from '../utils/actions';

/** Where text in a check's command or a prompt can be filled in, as the design says it. */
export const FILL_IN_HINT = `Fill-ins, in a check’s command or what you tell the agent: ${FILL_INS.join(' ')}`;

/** What each field of an action asks for. */
const FIELDS: Record<
  ActionField,
  {label: string; placeholder: string; mono?: boolean; hint?: string}
> = {
  text: {label: 'What to tell the agent', placeholder: 'Run the linter first'},
  command: {
    label: 'Command',
    placeholder: 'vp test',
    mono: true,
    hint: 'With none, it runs nothing and passes',
  },
};

export interface ActionListProps {
  /** The field's name, like `When it leaves`. */
  label: string;
  /** Where the actions run, which says what can be added. */
  place: ActionPlace;
  actions: readonly WorkflowAction[];
  /** What shows while there is none. */
  empty: string;
  /** The add action's words, like `Run a check, approve, or tell the agent`. */
  addLabel: string;
  /** Saves the whole list, in the order they run. */
  onSave: (actions: WorkflowAction[]) => Promise<unknown>;
}

/** Actions a column or transition runs, in order: each can be taken out, and more added in place. */
export function ActionList({
  label,
  place,
  actions,
  empty,
  addLabel,
  onSave,
}: ActionListProps) {
  const types = actionTypesFor(place);
  const [adding, setAdding] = useState(false);
  const [type, setType] = useState<ActionType>(types[0] ?? 'approve');
  const [values, setValues] = useState<Partial<Record<ActionField, string>>>(
    {},
  );
  const [error, setError] = useState<string | null>(null);
  const action = actionOf(type, values);
  // Where a check can go, the design lists the fill-ins under the field.
  const fillIns = place === 'onLeave' || place === 'before';

  async function save(next: WorkflowAction[]): Promise<boolean> {
    setError(null);
    try {
      await onSave(next);
      return true;
    } catch (e) {
      setError(messageOf(e));
      return false;
    }
  }

  function close(): void {
    setAdding(false);
    setType(types[0] ?? 'approve');
    setValues({});
  }

  return (
    <InspectorField label={label} hint={fillIns ? FILL_IN_HINT : undefined}>
      {actions.length === 0 ? (
        <p className="text-small text-faint">{empty}</p>
      ) : (
        <ol aria-label={label} className="flex flex-col gap-6">
          <SlideList>
            {actions.map((a, at) => (
              <SlideIn
                // An action has no id; its place and words stand for it.
                key={`${at}-${actionText(a)}`}
                as="li"
                className="flex items-start gap-8 text-body text-fg-soft"
              >
                <span className="min-w-0 flex-1 break-words">
                  {actionText(a)}
                </span>
                <IconButton
                  icon={X}
                  label={`Remove ${actionText(a)}`}
                  onClick={() => save(actions.filter((_, i) => i !== at))}
                  className="mt-4"
                />
              </SlideIn>
            ))}
          </SlideList>
        </ol>
      )}
      {adding ? (
        <EditPanel
          label={`Add to ${label}`}
          confirmLabel="Add"
          confirmDisabled={action === null}
          onConfirm={async () => {
            if (action && (await save([...actions, action]))) close();
          }}
          onCancel={close}
        >
          {types.length > 1 && (
            <RadioOptions
              label="What it does"
              options={types.map(t => ({value: t, label: ACTIONS[t].label}))}
              value={type}
              onValueChange={next => {
                const picked = types.find(t => t === next);
                if (!picked) return;
                setType(picked);
                setValues({});
              }}
            />
          )}
          {fieldsOf(type).map(field => (
            <TextField
              key={field}
              label={FIELDS[field].label}
              placeholder={FIELDS[field].placeholder}
              hint={FIELDS[field].hint}
              mono={FIELDS[field].mono}
              multiline={field === 'text'}
              value={values[field] ?? ''}
              onValueChange={value => setValues({...values, [field]: value})}
            />
          ))}
        </EditPanel>
      ) : (
        <TextAction
          kind="add"
          onClick={() => setAdding(true)}
          className="self-start text-small"
        >
          {addLabel}
        </TextAction>
      )}
      {error && (
        <p role="alert" className="text-small text-failed">
          {error}
        </p>
      )}
    </InspectorField>
  );
}
