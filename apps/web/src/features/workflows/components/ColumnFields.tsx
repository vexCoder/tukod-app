import {
  Checkbox,
  ColorSwatches,
  InspectorField,
  PromptField,
  RadioOptions,
  Segmented,
  WayOut,
} from '@tukod/ui';
import {Bot, User} from 'lucide-react';
import {useState} from 'react';
import {messageOf, type Column, type Workflow} from '@/lib/api';
import {useUpdateColumn} from '../api/workflows';
import {wayOutHint} from '../utils/actions';
import type {Picked} from '../utils/canvas';
import {ActionList} from './ActionList';
import {NameField} from './NameField';
import {TRIGGER_ICONS} from './TransitionEdge';

const WORKERS = [
  {value: 'agent', label: 'Claude Code', icon: Bot},
  {value: 'manual', label: 'You', icon: User},
] as const;

const CATEGORIES = [
  {value: 'unstarted', label: 'Not started'},
  {value: 'started', label: 'Started'},
  {value: 'done', label: 'Done'},
] as const;

const SESSIONS = [
  {
    value: 'item',
    label: 'The work item’s own session',
    description: 'One story across the columns',
  },
  {value: 'column', label: 'One this column keeps for it'},
  {value: 'each_time', label: 'A new one each time it comes in'},
] as const;

export interface ColumnFieldsProps {
  column: Column;
  whole: Workflow;
  /** The column was just added: its name is typed first. */
  fresh?: boolean;
  onPick: (picked: Picked) => void;
}

/** A column in the inspector, field by field: each change is saved at once. */
export function ColumnFields({
  column,
  whole,
  fresh,
  onPick,
}: ColumnFieldsProps) {
  const update = useUpdateColumn(whole.workflow);
  const [prompt, setPrompt] = useState(column.prompt);
  const [error, setError] = useState<string | null>(null);
  const save = async (edit: Partial<Omit<Column, 'id'>>) => {
    setError(null);
    try {
      await update.mutateAsync({id: column.id, ...edit});
    } catch (e) {
      setError(messageOf(e));
    }
  };
  const agent = column.kind === 'agent';
  const waysOut = whole.transitions.filter(t => t.fromColumnId === column.id);

  return (
    <>
      {error && (
        <p role="alert" className="text-small text-failed">
          {error}
        </p>
      )}
      <NameField
        value={column.name}
        autoFocus={fresh}
        onSave={name => update.mutateAsync({id: column.id, name})}
      />
      <InspectorField label="Colour">
        <ColorSwatches
          value={column.color}
          onValueChange={color => save({color})}
        />
      </InspectorField>
      <Segmented
        label="Who works it"
        options={WORKERS}
        value={column.kind}
        onValueChange={kind => save({kind})}
      />
      <Segmented
        label="Counts as"
        options={CATEGORIES}
        value={column.category}
        onValueChange={category => save({category})}
      />
      {agent && (
        <>
          <PromptField
            label="Prompt"
            value={prompt}
            onValueChange={setPrompt}
            onCommit={value =>
              value === column.prompt ? undefined : save({prompt: value})
            }
            hint="Sent to Claude Code each time a work item comes in"
          />
          <InspectorField label="Claude Code can" hint="Off, it can only read">
            <Checkbox
              checked={column.canEdit}
              onCheckedChange={canEdit => save({canEdit})}
            >
              Edit code and run commands
            </Checkbox>
          </InspectorField>
          <InspectorField label="Works in">
            <RadioOptions
              label="Works in"
              options={SESSIONS}
              value={column.session}
              onValueChange={next => {
                const session = SESSIONS.find(s => s.value === next)?.value;
                if (session) void save({session});
              }}
            />
          </InspectorField>
        </>
      )}
      <ActionList
        label="When a work item arrives"
        place="onEnter"
        actions={column.onEnter}
        empty="Nothing yet"
        addLabel="Approve, or tell the agent"
        onSave={onEnter => update.mutateAsync({id: column.id, onEnter})}
      />
      <ActionList
        label="When it leaves"
        place="onLeave"
        actions={column.onLeave}
        empty="Nothing yet. A check here can keep the work item from leaving."
        addLabel="Run a check, approve, or tell the agent"
        onSave={onLeave => update.mutateAsync({id: column.id, onLeave})}
      />
      <InspectorField label="Ways out">
        {waysOut.length === 0 ? (
          <p className="text-small text-faint">
            None yet. Drag from a handle to another column to add one.
          </p>
        ) : (
          waysOut.map(t => (
            <WayOut
              key={t.id}
              icon={TRIGGER_ICONS[t.trigger]}
              name={t.name}
              to={whole.columns.find(c => c.id === t.toColumnId)?.name ?? ''}
              hint={wayOutHint(t)}
              onOpen={() => onPick({kind: 'transition', id: t.id})}
            />
          ))
        )}
      </InspectorField>
    </>
  );
}
