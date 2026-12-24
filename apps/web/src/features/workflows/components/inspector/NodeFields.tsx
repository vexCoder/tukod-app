import {
  Checkbox,
  ColumnMark,
  InspectorField,
  MessageField,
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
import {blanksFor} from '../../utils/blanks';
import {infoOf, labelOf} from '../../utils/catalog';
import {landingColumn, numberIn, textIn, textsIn} from '../../utils/summary';
import {switchOf} from '../../utils/ways';
import {ClearSessionFields} from './ClearSessionFields';
import {SendFields} from './SendFields';

/** What a Select offers for "none", since an option needs a value. */
export const NONE = 'none';

export interface NodeFieldsProps {
  node: WorkflowNode;
  whole: Workflow;
  types: readonly NodeTypeInfo[];
  /** A Which column? whose event isn't a move: it can't be on moved to or from. */
  onlyIsIn?: boolean;
  /** Lays these settings over the node's. A refusal shows where it was made. */
  onConfig: (config: Record<string, unknown>) => Promise<unknown>;
}

/** A node's own settings, by its type (handover §6, The inspector). */
export function NodeFields(props: NodeFieldsProps) {
  const {node, whole, types, onlyIsIn, onConfig} = props;
  const config = node.config;
  const set = (key: string) => (value: unknown) =>
    void onConfig({[key]: value});
  const columns = columnOptions(whole);
  const agents = agentOptions(whole);
  /** For what only a task's move gives. */
  const ofMove = onlyIsIn && {disabled: true, title: 'Needs a task move'};
  switch (node.type) {
    case 'send':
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
          <Segmented
            label="Where"
            options={[
              {value: 'to', label: 'Moved to', ...ofMove},
              {value: 'from', label: 'Moved from', ...ofMove},
              {value: 'in', label: 'Is in'},
            ]}
            value={(textIn(config, 'which') ?? 'in') as 'in' | 'from' | 'to'}
            onValueChange={set('which')}
          />
          <WaysField {...props} label="Columns" />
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
        <PickSome
          label="Agents"
          options={agents}
          value={textsIn(config, 'agentIds')}
          onValueChange={set('agentIds')}
          hint="Yes when it was any of these."
        />
      );
    case 'task_is':
      return <WaysField {...props} label="Statuses" />;
    case 'test_cases_pass':
      return (
        <TestCasesFields
          atLeast={numberIn(config, 'atLeast')}
          onConfig={onConfig}
        />
      );
    case 'has_label':
      return (
        <WordField
          key={node.id}
          label="Labels"
          value={textsIn(config, 'labels').join(', ')}
          placeholder="auth, database"
          hint="Commas between them. Yes when it has any of these."
          onCommit={value => set('labels')(partsOf(value, ','))}
        />
      );
    case 'touches_files':
      return (
        <WordField
          key={node.id}
          label="Files"
          value={textsIn(config, 'patterns').join('\n')}
          placeholder="src/db/**"
          hint="One path pattern a line: ** is any folders, * anything but a slash. Yes when any of them match."
          mono
          multiline
          onCommit={value => set('patterns')(partsOf(value, '\n'))}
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
      return <ReasonField key={node.id} {...props} />;
    default:
      return <Blanks info={infoOf(types, node.type)} />;
  }
}

/** What was typed, split into its parts, blank ones left out. */
function partsOf(value: string, between: string): string[] {
  return value
    .split(between)
    .map(part => part.trim())
    .filter(part => part !== '');
}

interface PickSomeProps {
  label: string;
  options: readonly SelectOption[];
  value: readonly string[];
  onValueChange: (value: string[]) => void;
  hint: string;
  /** What each is wired to, faint after it. */
  notes?: ReadonlyMap<string, string>;
}

/** Any number of the options, each ticked on its own, kept in their order. */
function PickSome({
  label,
  options,
  value,
  onValueChange,
  hint,
  notes,
}: PickSomeProps) {
  return (
    <InspectorField label={label} hint={hint}>
      <div className="flex flex-col gap-8">
        {options.map(option => (
          <Checkbox
            key={option.value}
            checked={value.includes(option.value)}
            onCheckedChange={checked =>
              onValueChange(
                options
                  .map(o => o.value)
                  .filter(v =>
                    v === option.value ? checked : value.includes(v),
                  ),
              )
            }
          >
            <span className="flex min-w-0 items-center gap-8">
              {option.before}
              <span className="truncate">{option.label}</span>
              {notes?.has(option.value) && (
                <span className="shrink-0 text-small text-faint">
                  {notes.get(option.value)}
                </span>
              )}
            </span>
          </Checkbox>
        ))}
      </div>
    </InspectorField>
  );
}

/** A switch's choices, each ticked for a way out of its own, saying what it is wired to. */
function WaysField({
  node,
  whole,
  types,
  onConfig,
  label,
}: NodeFieldsProps & {label: string}) {
  const by = switchOf(node, whole.columns);
  if (!by) return null;
  const notes = new Map<string, string>();
  for (const {id} of by.choices) {
    const to = whole.wires
      .filter(w => w.fromNodeId === node.id && w.fromPort === id)
      .flatMap(w => whole.nodes.find(n => n.id === w.toNodeId) ?? [])
      .map(n => labelOf(n, types));
    if (to.length > 0) notes.set(id, `wired to ${to.join(', ')}`);
  }
  return (
    <PickSome
      label={label}
      options={by.choices.map(c => ({
        value: c.id,
        label: c.label,
        ...(c.color && {before: <ColumnMark color={c.color} decorative />}),
      }))}
      value={textsIn(node.config, by.setting)}
      onValueChange={next => void onConfig({[by.setting]: next})}
      hint="Each one ticked is a way out. Anything else goes out by Else. Unticking one removes its wire."
      notes={notes}
    />
  );
}

/** Block: what it says, with the blanks it can fill in. */
function ReasonField({node, whole, types, onConfig}: NodeFieldsProps) {
  const saved = textIn(node.config, 'reason') ?? '';
  const [text, setText] = useState(saved);
  return (
    <MessageField
      label="Why"
      value={text}
      onValueChange={setText}
      onCommit={value => {
        if (value.trim() !== saved.trim())
          void onConfig({reason: value.trim()});
      }}
      blanks={blanksFor(node.id, whole, types)}
      note="The card snaps back and says this. An agent that tried is told the same. {left} is the work items left."
      placeholder="Finish first: {left}"
    />
  );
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
              ? `Where new tasks start: ${landing.name}`
              : 'Where new tasks start',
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
