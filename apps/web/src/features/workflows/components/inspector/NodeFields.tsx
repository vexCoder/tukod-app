import {
  ColumnMark,
  InspectorField,
  Segmented,
  Select,
  type SelectOption,
  TextField,
} from '@tukod/ui';
import {type KeyboardEvent, type ReactNode, useState} from 'react';
import {
  messageOf,
  type NodeTypeInfo,
  type Workflow,
  type WorkflowNode,
} from '@/lib/api';
import {infoOf} from '../../utils/catalog';
import {landingColumn, numberIn, textIn} from '../../utils/summary';
import {ClearSessionFields} from './ClearSessionFields';
import {SendFields} from './SendFields';

/** What a Select offers for "none", since an option needs a value. */
export const NONE = 'none';

export interface NodeFieldsProps {
  node: WorkflowNode;
  whole: Workflow;
  types: readonly NodeTypeInfo[];
  /** Lays these settings over the node's. A refusal shows where it was made. */
  onConfig: (config: Record<string, unknown>) => Promise<unknown>;
}

/** A node's own settings, by its type (handover §6, The inspector). */
export function NodeFields(props: NodeFieldsProps) {
  const {node, whole, types, onConfig} = props;
  const config = node.config;
  const set = (key: string) => (value: unknown) =>
    void onConfig({[key]: value});
  const columns = columnOptions(whole);
  const agents = agentOptions(whole);
  switch (node.type) {
    case 'send':
    case 'do_work_items':
      // Another node starts with its own message.
      return <SendFields key={node.id} {...props} />;
    case 'clear_session':
      return <ClearSessionFields {...props} />;
    case 'session_finished':
    case 'session_stuck':
    case 'question_asked':
      return (
        <>
          <Select
            label="Agent"
            options={[{value: NONE, label: 'Any agent'}, ...agents]}
            value={textIn(config, 'agentId') ?? NONE}
            onValueChange={next => set('agentId')(next === NONE ? null : next)}
            hint="Only this agent's turns set it off."
          />
          <Blanks info={infoOf(types, node.type)} />
        </>
      );
    case 'column_is':
      return (
        <>
          <Select
            label="Column"
            options={columns}
            value={textIn(config, 'columnId')}
            onValueChange={set('columnId')}
            placeholder="Pick a column"
          />
          <Segmented
            label="Where"
            options={[
              {value: 'in', label: 'Is in'},
              {value: 'from', label: 'Moved from'},
              {value: 'to', label: 'Moved to'},
            ]}
            value={(textIn(config, 'which') ?? 'in') as 'in' | 'from' | 'to'}
            onValueChange={set('which')}
          />
        </>
      );
    case 'moved_by':
      return (
        <Segmented
          label="Moved by"
          options={[
            {value: 'person', label: 'You'},
            {value: 'workflow', label: 'The workflow'},
            {value: 'agent', label: 'An agent'},
          ]}
          value={(textIn(config, 'by') ?? 'person') as 'person'}
          onValueChange={set('by')}
        />
      );
    case 'agent_is':
      return (
        <Select
          label="Agent"
          options={agents}
          value={textIn(config, 'agentId')}
          onValueChange={set('agentId')}
          placeholder="Pick an agent"
        />
      );
    case 'task_is':
      return (
        <Segmented
          label="Task is"
          options={[
            {value: 'working', label: 'Working'},
            {value: 'idle', label: 'Idle'},
            {value: 'waiting', label: 'Waiting on you'},
            {value: 'stuck', label: 'Stuck'},
          ]}
          value={(textIn(config, 'state') ?? 'idle') as 'idle'}
          onValueChange={set('state')}
        />
      );
    case 'test_cases_pass':
      return (
        <TestCasesFields
          atLeast={numberIn(config, 'atLeast')}
          onConfig={onConfig}
        />
      );
    case 'has_tag':
      return (
        <WordField
          key={node.id}
          label="Tag"
          value={textIn(config, 'tag') ?? ''}
          placeholder="auth"
          onCommit={set('tag')}
        />
      );
    case 'touches_files':
      return (
        <WordField
          key={node.id}
          label="Files"
          value={textIn(config, 'pattern') ?? ''}
          placeholder="src/db/**"
          hint="A path pattern: ** is any folders, * anything but a slash."
          mono
          onCommit={set('pattern')}
        />
      );
    case 'column_has_room':
      return (
        <>
          <Select
            label="Column"
            options={columns}
            value={textIn(config, 'columnId')}
            onValueChange={set('columnId')}
            placeholder="Pick a column"
          />
          <NumberField
            key={node.id}
            label="Fewer than"
            value={numberIn(config, 'max')}
            hint="Tasks in it: a cap on how many run at once."
            onCommit={set('max')}
          />
        </>
      );
    case 'move':
      return <MoveFields {...props} />;
    case 'refuse':
      return (
        <WordField
          key={node.id}
          label="Reason"
          value={textIn(config, 'reason') ?? ''}
          placeholder="In progress takes 3 tasks at a time"
          hint="The card snaps back, and this says why."
          multiline
          onCommit={set('reason')}
        />
      );
    default:
      return <Blanks info={infoOf(types, node.type)} />;
  }
}

/** The workflow's columns, each with its colour, to pick from. */
function columnOptions(whole: Workflow): SelectOption[] {
  return whole.columns.map(c => ({
    value: c.id,
    label: c.name,
    before: <ColumnMark color={c.color} decorative />,
  }));
}

function agentOptions(whole: Workflow): SelectOption[] {
  return whole.agents.map(a => ({value: a.id, label: a.name}));
}

/** The blanks an event gives the Sends after it, as chips. */
function Blanks({info}: {info: NodeTypeInfo | undefined}) {
  if (!info || info.blanks.length === 0) return null;
  return (
    <InspectorField
      label="Blanks it gives"
      hint="A Send after it can put these in its message."
    >
      <div className="flex flex-wrap gap-6">
        {info.blanks.map(blank => (
          <span
            key={blank}
            className="border border-edge px-6 py-1 font-mono text-caption text-muted"
          >{`{${blank}}`}</span>
        ))}
      </div>
    </InspectorField>
  );
}

/** Saves on Enter, or once it is left. */
function commitOnLeave(commit: () => void) {
  return {
    onBlur: commit,
    onKeyDown: (event: KeyboardEvent) => {
      if (
        event.key === 'Enter' &&
        !(event.target instanceof HTMLTextAreaElement)
      ) {
        event.preventDefault();
        commit();
      }
    },
  };
}

interface WordFieldProps {
  label: string;
  value: string;
  placeholder?: string;
  hint?: string;
  mono?: boolean;
  multiline?: boolean;
  onCommit: (value: string) => unknown;
}

/** A setting typed in, saved once it changed and is left. */
function WordField({label, value, onCommit, ...field}: WordFieldProps) {
  const [draft, setDraft] = useState(value);
  const commit = () => {
    if (draft.trim() !== value.trim()) void onCommit(draft.trim());
  };
  return (
    <div {...commitOnLeave(commit)}>
      <TextField
        label={label}
        value={draft}
        onValueChange={setDraft}
        {...field}
      />
    </div>
  );
}

interface NumberFieldProps {
  label: string;
  value: number | null;
  hint?: string;
  onCommit: (value: number) => unknown;
}

/** A whole number typed in, saved once it changed and is left. */
function NumberField({label, value, hint, onCommit}: NumberFieldProps) {
  const [draft, setDraft] = useState(value === null ? '' : String(value));
  const [error, setError] = useState<string | null>(null);
  const commit = () => {
    const number = Number(draft.trim());
    if (draft.trim() === '' || !Number.isInteger(number) || number < 0) {
      setError('A whole number, like 3.');
      return;
    }
    setError(null);
    if (number !== value) void onCommit(number);
  };
  return (
    <div {...commitOnLeave(commit)}>
      <TextField
        label={label}
        value={draft}
        onValueChange={setDraft}
        error={error}
        {...(hint && {hint})}
      />
    </div>
  );
}

/** Test cases pass: all of them, or at least some number. */
function TestCasesFields({
  atLeast,
  onConfig,
}: {
  atLeast: number | null;
  onConfig: NodeFieldsProps['onConfig'];
}) {
  const [some, setSome] = useState(atLeast !== null);
  return (
    <>
      <Segmented
        label="Pass"
        options={[
          {value: 'all', label: 'All'},
          {value: 'some', label: 'At least'},
        ]}
        value={some ? 'some' : 'all'}
        onValueChange={next => {
          setSome(next === 'some');
          if (next === 'all') void onConfig({atLeast: null});
        }}
      />
      {some && (
        <NumberField
          label="At least"
          value={atLeast}
          hint="Of all its work items’ test cases, as agents marked them."
          onCommit={n => onConfig({atLeast: n})}
        />
      )}
    </>
  );
}

/** Move: where to, and which task, this one, the next in a column, or one by number. */
function MoveFields({node, whole, onConfig}: NodeFieldsProps) {
  const config = node.config;
  const target = (textIn(config, 'target') ?? 'this') as
    | 'this'
    | 'next'
    | 'number';
  const landing = landingColumn(whole);
  const [error, setError] = useState<string | null>(null);
  const save = async (edit: Record<string, unknown>) => {
    setError(null);
    try {
      await onConfig(edit);
    } catch (e) {
      setError(messageOf(e));
    }
  };
  let more: ReactNode = null;
  if (target === 'next') {
    more = (
      <Select
        label="From"
        options={[
          {
            value: NONE,
            label: landing
              ? `The first not started: ${landing.name}`
              : 'The first not started',
          },
          ...columnOptions(whole),
        ]}
        value={textIn(config, 'fromColumnId') ?? NONE}
        onValueChange={next =>
          void save({fromColumnId: next === NONE ? null : next})
        }
      />
    );
  } else if (target === 'number') {
    more = (
      <NumberField
        key={node.id}
        label="Task"
        value={numberIn(config, 'number')}
        hint="Its number: 12 for TUK-12."
        onCommit={n => save({number: n})}
      />
    );
  }
  return (
    <>
      <Select
        label="To"
        options={columnOptions(whole)}
        value={textIn(config, 'columnId')}
        onValueChange={next => void save({columnId: next})}
        placeholder="Pick a column"
      />
      <Segmented
        label="Moves"
        options={[
          {value: 'this', label: 'This task'},
          {value: 'next', label: 'Next in a column'},
          {value: 'number', label: 'By number'},
        ]}
        value={target}
        onValueChange={next => void save({target: next})}
      />
      {more}
      {error && (
        <p role="alert" className="text-small text-failed">
          {error}
        </p>
      )}
    </>
  );
}
