import {ColumnMark, Icon, PromptField, Segmented} from '@tukod/ui';
import {ArrowRight} from 'lucide-react';
import {useState} from 'react';
import {messageOf, type Transition, type Workflow} from '@/lib/api';
import {useUpdateTransition} from '../api/workflows';
import {promptHint, TRIGGERS} from '../utils/actions';
import {ActionList} from './ActionList';
import {NameField} from './NameField';
import {TRIGGER_ICONS} from './TransitionEdge';

const MOVERS = (['manual', 'agent_finished', 'auto'] as const).map(value => ({
  value,
  label: TRIGGERS[value],
  icon: TRIGGER_ICONS[value],
}));

/** Where a transition goes, under its name: the column it leaves, then the one it leads to. */
export function TransitionRoute({
  transition,
  whole,
}: {
  transition: Transition;
  whole: Workflow;
}) {
  const from = whole.columns.find(c => c.id === transition.fromColumnId);
  const to = whole.columns.find(c => c.id === transition.toColumnId);
  if (!from || !to) return null;
  return (
    <p className="flex items-center gap-6 pl-24 text-small text-muted">
      <ColumnMark color={from.color}>{from.name}</ColumnMark>
      <Icon icon={ArrowRight} size={12} label="to" className="text-faint" />
      <ColumnMark color={to.color}>{to.name}</ColumnMark>
    </p>
  );
}

export interface TransitionFieldsProps {
  transition: Transition;
  whole: Workflow;
}

/** A transition in the inspector, field by field: each change is saved at once. */
export function TransitionFields({transition, whole}: TransitionFieldsProps) {
  const update = useUpdateTransition(whole.workflow);
  const [prompt, setPrompt] = useState(transition.prompt);
  const [asks, setAsks] = useState(transition.formLabel ?? '');
  const [error, setError] = useState<string | null>(null);
  const save = async (edit: Partial<Omit<Transition, 'id'>>) => {
    setError(null);
    try {
      await update.mutateAsync({id: transition.id, ...edit});
    } catch (e) {
      setError(messageOf(e));
    }
  };
  const from = whole.columns.find(c => c.id === transition.fromColumnId);
  const to = whole.columns.find(c => c.id === transition.toColumnId);

  return (
    <>
      {error && (
        <p role="alert" className="text-small text-failed">
          {error}
        </p>
      )}
      <NameField
        value={transition.name}
        onSave={name => update.mutateAsync({id: transition.id, name})}
      />
      <Segmented
        label="Moved by"
        options={MOVERS}
        value={transition.trigger}
        onValueChange={trigger => save({trigger})}
      />
      <PromptField
        label="Its prompt"
        value={prompt}
        onValueChange={setPrompt}
        onCommit={value =>
          value === transition.prompt ? undefined : save({prompt: value})
        }
        hint={from && to ? promptHint(from, to) : undefined}
      />
      {transition.trigger === 'manual' && (
        <PromptField
          label="Asks when you move it"
          value={asks}
          onValueChange={setAsks}
          onCommit={value =>
            value === (transition.formLabel ?? '')
              ? undefined
              : save({formLabel: value})
          }
          hint="Leave it empty to move without asking"
        />
      )}
      <ActionList
        label="Checks before it"
        place="before"
        actions={transition.before}
        empty="None. A failing check stops the move."
        addLabel="Run a check"
        onSave={before => update.mutateAsync({id: transition.id, before})}
      />
      <ActionList
        label="After it"
        place="after"
        actions={transition.after}
        empty="Nothing yet"
        addLabel="Approve, or tell the agent"
        onSave={after => update.mutateAsync({id: transition.id, after})}
      />
    </>
  );
}
