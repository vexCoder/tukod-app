import {
  AgentLogo,
  AddRow,
  ListEditor,
  ListLayout,
  ListRow,
  MessageField,
  MoreMenu,
  RowMeta,
  Select,
  type SelectOption,
  TextField,
} from '@tukod/ui';
import {Bot, Pencil, Send, Trash2, TriangleAlert} from 'lucide-react';
import {useState} from 'react';
import {useCodingAgents} from '@/api/coding-agents';
import {
  type CodingAgent,
  messageOf,
  type Workflow,
  type WorkflowAgent,
} from '@/lib/api';
import {useAsked} from '@/stores/asks';
import {
  AUTO,
  type AutoCompact,
  autoCompactChoices,
  autoCompactFromKey,
  autoCompactKey,
  autoCompactName,
  choicesOf,
  compactsItself,
  defaultNote,
  goneFromAgent,
  isGone,
  nameOf,
  type Setting,
  SETTING_NAMES,
  SETTINGS,
} from '@/utils/coding-agents';
import {useAddAgent, useRemoveAgent, useUpdateAgent} from '../../api/workflows';
import {
  INSTRUCTION_BLOCKS,
  NEW_AGENT_INSTRUCTIONS,
  TASK_BLANKS,
} from '../../utils/blanks';
import {agentLine, counted, sendsTo} from '../../utils/lists';

/**
 * A Select's value for Default: left to the coding agent's default from
 * Settings, kept as none. No coding agent's ids start with a colon.
 */
const DEFAULT = ':default';

/**
 * An agent's setup, as its editor holds it; `null` is the coding agent's
 * default from Settings.
 */
interface AgentDraft {
  name: string;
  agent: string;
  mode: string | null;
  model: string | null;
  effort: string | null;
  autoCompact: AutoCompact | null;
  instructions: string;
}

/** A new agent is Claude Code, on Settings' defaults, told every block. */
function draftOf(agent: WorkflowAgent | null): AgentDraft {
  return {
    name: agent?.name ?? '',
    agent: agent?.agent ?? 'claude-code',
    mode: agent?.mode ?? null,
    model: agent?.model ?? null,
    effort: agent?.effort ?? null,
    autoCompact: agent?.autoCompact ?? null,
    instructions: agent?.instructions ?? NEW_AGENT_INSTRUCTIONS,
  };
}

/** The options, with what is set now among them even when it isn't one of them. */
function withCurrent(
  options: SelectOption[],
  value: string | null,
): SelectOption[] {
  return value === null || options.some(o => o.value === value)
    ? options
    : [...options, {value, label: value}];
}

/**
 * The workflow's named agents as a list (handover §6, The Agents tab): each
 * with how it is set up and how many nodes tell it something, edited in place,
 * ending in Add agent. An agent is only a definition: it starts on the
 * first Send to it.
 */
export function AgentsTab({whole}: {whole: Workflow}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useAsked('add-agent', whole.workflow.id, () => setEditing('new'));
  useAsked('edit-agent', whole.workflow.id, ({id}) => setEditing(id ?? null));
  const {agents: codingAgents} = useCodingAgents();
  const remove = useRemoveAgent(whole.workflow);

  async function removeAgent(agent: WorkflowAgent): Promise<void> {
    setError(null);
    try {
      await remove.mutateAsync({id: agent.id});
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <ListLayout notice={error}>
      <div role="list" aria-label="Agents">
        {whole.agents.map(agent =>
          editing === agent.id ? (
            <AgentEditor
              key={agent.id}
              whole={whole}
              agent={agent}
              codingAgents={codingAgents}
              onDone={() => setEditing(null)}
            />
          ) : (
            <div role="listitem" key={agent.id}>
              <ListRow
                icon={<AgentLogo agent={agent.agent} />}
                title={agent.name}
                line={
                  <span className="truncate text-small text-faint">
                    {agentLine(agent, codingAgents)}
                  </span>
                }
                meta={
                  <RowMeta icon={Send} width={84}>
                    {counted(sendsTo(agent.id, whole.nodes), 'node')}
                  </RowMeta>
                }
                actions={
                  <MoreMenu
                    label={`${agent.name}'s actions`}
                    actions={[
                      {
                        label: 'Edit agent',
                        icon: Pencil,
                        onSelect: () => setEditing(agent.id),
                      },
                      {
                        label: 'Remove agent',
                        icon: Trash2,
                        danger: true,
                        onSelect: () => void removeAgent(agent),
                      },
                    ]}
                  />
                }
                onOpen={() => setEditing(agent.id)}
              />
            </div>
          ),
        )}
      </div>
      {editing === 'new' ? (
        <AgentEditor
          whole={whole}
          agent={null}
          codingAgents={codingAgents}
          onDone={() => setEditing(null)}
        />
      ) : (
        <AddRow label="Add agent" onAdd={() => setEditing('new')} />
      )}
    </ListLayout>
  );
}

interface AgentEditorProps {
  whole: Workflow;
  agent: WorkflowAgent | null;
  codingAgents: readonly CodingAgent[];
  onDone: () => void;
}

/**
 * A named agent opened in place: its name, its coding agent and the options
 * that agent offers, each on Default until picked, and its instructions.
 */
function AgentEditor({whole, agent, codingAgents, onDone}: AgentEditorProps) {
  const [draft, setDraft] = useState<AgentDraft>(() => draftOf(agent));
  const [error, setError] = useState<string | null>(null);
  const add = useAddAgent(whole.workflow);
  const update = useUpdateAgent(whole.workflow);
  const set =
    <K extends keyof AgentDraft>(key: K) =>
    (value: AgentDraft[K]) =>
      setDraft(d => ({...d, [key]: value}));
  const coding = codingAgents.find(c => c.id === draft.agent);
  const named = agent?.name ?? (draft.name.trim() || null);
  const name = named ?? 'This agent';
  // What the coding agent offers; while it can't say, what is set already.
  const settings = SETTINGS.filter(setting =>
    coding?.options
      ? choicesOf(coding, setting).length > 0
      : draft[setting] !== null,
  );
  const compacts = !compactsItself(draft.agent);
  const gone = settings.find(setting =>
    isGone(coding, setting, draft[setting]),
  );

  async function save(): Promise<void> {
    setError(null);
    try {
      if (agent) await update.mutateAsync({id: agent.id, ...draft});
      else await add.mutateAsync({workflowId: whole.workflow.id, ...draft});
      onDone();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <ListEditor
      icon={Bot}
      confirmLabel={agent ? 'Save' : 'Add agent'}
      onConfirm={save}
      onCancel={onDone}
      className="pb-14"
    >
      <TextField
        label="Name"
        value={draft.name}
        onValueChange={set('name')}
        placeholder="Reviewer"
        error={error}
        autoFocus
      />
      <Select
        label="Coding agent"
        options={withCurrent(
          codingAgents.map(c => ({value: c.id, label: c.name})),
          draft.agent,
        )}
        value={draft.agent}
        // Another coding agent has its own options: each starts on Default.
        onValueChange={value =>
          setDraft(d => ({
            ...d,
            agent: value,
            mode: null,
            model: null,
            effort: null,
            autoCompact: null,
          }))
        }
      />
      <div className="flex flex-col gap-10">
        <div className="flex flex-wrap gap-x-16 gap-y-12">
          {settings.map(setting => (
            <OptionSelect
              key={setting}
              coding={coding}
              setting={setting}
              value={draft[setting]}
              onValueChange={set(setting)}
            />
          ))}
          {compacts && (
            <Select
              label="Auto-compact"
              options={[
                {value: DEFAULT, label: 'Default'},
                ...autoCompactChoices(draft.autoCompact).map(c => ({
                  value: autoCompactKey(c),
                  label: autoCompactName(c),
                })),
              ]}
              value={
                draft.autoCompact === null
                  ? DEFAULT
                  : autoCompactKey(draft.autoCompact)
              }
              onValueChange={key =>
                set('autoCompact')(
                  key === DEFAULT ? null : autoCompactFromKey(key),
                )
              }
              hint={
                draft.autoCompact === null ? autoCompactNote(coding) : undefined
              }
              className="w-200"
            />
          )}
        </div>
        <p
          className={gone ? 'text-small text-fg-soft' : 'text-small text-faint'}
        >
          {optionsLine(coding, draft, name, gone, compacts)}
        </p>
      </div>
      <MessageField
        label="Instructions"
        value={draft.instructions}
        onValueChange={set('instructions')}
        blocks={INSTRUCTION_BLOCKS}
        blanks={TASK_BLANKS}
        note={
          <>
            All that {named ?? 'this agent'} starts a task with. Each block is
            the whole text as it is then.
            {!draft.instructions.includes('{rules}') && (
              <span role="note" className="mt-4 block text-needs-you">
                {name} won’t see the project’s rules.
              </span>
            )}
          </>
        }
        placeholder="Nothing: a blank agent."
      />
    </ListEditor>
  );
}

/**
 * One of the options a coding agent offers, as it names them, starting with
 * Default, beside it what Default is from Settings. A value it no longer
 * offers stays picked, in orange.
 */
function OptionSelect({
  coding,
  setting,
  value,
  onValueChange,
}: {
  coding: CodingAgent | undefined;
  setting: Setting;
  value: string | null;
  onValueChange: (value: string | null) => void;
}) {
  const gone = isGone(coding, setting, value);
  const options: SelectOption[] = [
    {value: DEFAULT, label: 'Default'},
    ...choicesOf(coding, setting).map(c => ({value: c.id, label: c.name})),
  ];
  if (value !== null && !options.some(o => o.value === value)) {
    options.push({
      value,
      label: `${nameOf(coding, setting, value)} · no longer offered`,
      before: (
        <TriangleAlert
          size={12}
          strokeWidth={1.75}
          className="shrink-0 text-needs-you"
          aria-hidden
        />
      ),
    });
  }
  return (
    <Select
      label={SETTING_NAMES[setting]}
      options={options}
      value={value ?? DEFAULT}
      onValueChange={next => onValueChange(next === DEFAULT ? null : next)}
      hint={value === null ? defaultNote(coding, setting) : undefined}
      className={
        gone
          ? 'w-200 [&_button]:border-needs-you [&_button>span]:text-needs-you'
          : 'w-200'
      }
    />
  );
}

/** What Default is for Auto-compact: Settings' value, or Auto. */
function autoCompactNote(coding: CodingAgent | undefined): string {
  const set = coding?.defaults.autoCompact ?? null;
  return set === null ? AUTO : `${autoCompactName(set)}, from Settings`;
}

/** The line under the options: where they come from, or what is no longer offered. */
function optionsLine(
  coding: CodingAgent | undefined,
  draft: AgentDraft,
  name: string,
  gone: Setting | undefined,
  compacts: boolean,
): string {
  if (!coding) return `tukod doesn't know the coding agent "${draft.agent}".`;
  if (gone) return goneFromAgent(coding, gone, draft[gone]!, name);
  if (!coding.options) {
    return `${coding.name} can't say what it offers right now. Default follows Settings.`;
  }
  return compacts
    ? `Options read from ${coding.name}. Default follows Settings; Auto-compact is fixed when ${name}'s conversation starts.`
    : `Options read from ${coding.name}. Default follows Settings.`;
}
