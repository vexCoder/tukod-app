import {
  type Impact,
  ImpactMark,
  Properties,
  Property,
  type ScopePlace,
  Select,
} from '@tukod/ui';
import {useState} from 'react';
import {messageOf, type Task} from '@/lib/api';
import {useReadOnly} from '../../hooks/read-only';
import {EditInPlace} from '../EditInPlace';
import {Refusal} from '../task/parts';
import {LinkedTask} from '../task/TaskLinks';

const IMPACTS: ReadonlyArray<{value: Impact; label: string}> = [
  {value: 'low', label: 'Low'},
  {value: 'medium', label: 'Medium'},
  {value: 'high', label: 'High'},
];

export interface PlacePropertiesProps {
  task: Task;
  place: ScopePlace;
  onChange: (change: Partial<ScopePlace>) => Promise<unknown>;
}

/** Beside its page: the app it is in, how much could break, and its task. */
export function PlaceProperties({task, place, onChange}: PlacePropertiesProps) {
  const [refusal, setRefusal] = useState<string | null>(null);
  return (
    <Properties>
      <Property label="Scope">
        <EditInPlace
          label="Scope"
          kind="code"
          value={place.scope}
          placeholder="App or repo"
          required="It needs an app or a repo."
          onSave={scope => onChange({scope})}
        >
          <p className="font-mono text-small leading-20 wrap-anywhere text-fg-soft select-text">
            {place.scope}
          </p>
        </EditInPlace>
      </Property>
      <ImpactProperty
        impact={place.impact}
        onChange={impact => {
          setRefusal(null);
          onChange({impact}).catch((error: unknown) =>
            setRefusal(messageOf(error)),
          );
        }}
      />
      {refusal && <Refusal>{refusal}</Refusal>}
      <Property label="Task">
        <div>
          <LinkedTask projectId={task.projectId} task={task} />
        </div>
      </Property>
    </Properties>
  );
}

/** How much could break there, picked from a list. */
export function ImpactProperty({
  impact,
  onChange,
}: {
  impact: Impact;
  onChange: (impact: Impact) => void;
}) {
  const label = IMPACTS.find(i => i.value === impact)?.label;
  return (
    <Property label="Impact">
      {useReadOnly() ? (
        <p className="flex items-center gap-8 text-small text-muted">
          <ImpactMark impact={impact} decorative />
          {label}
        </p>
      ) : (
        <Select
          label="Impact"
          quiet
          className="self-start"
          options={IMPACTS.map(option => ({
            ...option,
            before: <ImpactMark impact={option.value} decorative />,
          }))}
          value={impact}
          onValueChange={next => {
            const picked = IMPACTS.find(i => i.value === next);
            if (picked && picked.value !== impact) onChange(picked.value);
          }}
        />
      )}
    </Property>
  );
}
