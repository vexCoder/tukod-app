import {
  AddRow,
  ListEditor,
  ListLayout,
  ListRow,
  MoreMenu,
  PromptPreview,
  RowMeta,
  Segmented,
  Select,
  TextField,
} from '@tukod/ui';
import {Bot, Pencil, Send, Trash2} from 'lucide-react';
import {useState} from 'react';
import {
  type CodingAgent,
  messageOf,
  type Workflow,
  type WorkflowAgent,
} from '@/lib/api';
import {
  useAddAgent,
  useCodingAgents,
  usePreviewSend,
  useRemoveAgent,
  useUpdateAgent,
} from '../../api/workflows';
import {
  agentLine,
  counted,
  firstSendTo,
  forkChoices,
  sendsTo,
} from '../../utils/lists';
import {instructionsParts, instructionsPreviewTitle} from '../../utils/preview';

/**
 * A Select's or Segmented's value for "the coding agent's own default",
 * kept as none; no coding agent's ids start with a colon.
 */
const OWN = ':own';
/** The Mode segment for a mode past the first three, picked under it. */
const OTHER = ':other';
/** The modes shown side by side: Ask, Auto and Plan for Claude Code. */
const MAIN_MODES = 3;

/** An agent's setup, as its editor holds it; `null` is the coding agent's own default. */
interface AgentDraft {
  name: string;
  agent: string;
  scope: WorkflowAgent['scope'];
  mode: string | null;
  model: string | null;
  effort: string | null;
  instructions: string;
  forkFromAgentId: string | null;
}

/** A new agent is Claude Code in auto, one per work item, as the backend makes one. */
function draftOf(agent: WorkflowAgent | null): AgentDraft {
  return {
    name: agent?.name ?? '',
    agent: agent?.agent ?? 'claude-code',
    scope: agent?.scope ?? 'item',
    mode: agent ? agent.mode : 'auto',
    model: agent?.model ?? null,
    effort: agent?.effort ?? null,
    instructions: agent?.instructions ?? '',
    forkFromAgentId: agent?.forkFromAgentId ?? null,
  };
}

/** One of the coding agent's choices, as an option. */
const optionOf = (choice: {id: string; name: string}) => ({
  value: choice.id,
  label: choice.name,
});

/** The options, with what is set now among them even when it isn't one of them. */
function withCurrent<T extends {value: string; label: string}>(
  options: T[],
  value: string | null,
): T[] {
  return value === null || options.some(o => o.value === value)
    ? options
    : [...options, {value, label: value} as T];
}

/**
 * The workflow's named agents as a list (handover §6, The Agents tab): each
 * with how it is set up and how many Sends go to it, edited in place,
 * ending in Add agent. An agent is only a definition: it starts on the
 * first Send to it.
 */
export function AgentsTab({
  whole,
  follow = null,
}: {
  whole: Workflow;
  /** The work item followed on a task's board, by number: the previews show what its agents get. */
  follow?: number | null;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const {data: codingAgents} = useCodingAgents();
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
              follow={follow}
              onDone={() => setEditing(null)}
            />
          ) : (
            <div role="listitem" key={agent.id}>
              <ListRow
                icon={
                  <Bot
                    size={14}
                    strokeWidth={1.75}
                    className="shrink-0 text-muted"
                    aria-hidden
                  />
                }
                title={agent.name}
                line={
                  <span className="truncate text-small text-faint">
                    {agentLine(agent, codingAgents)}
                  </span>
                }
                meta={
                  <RowMeta icon={Send} width={84}>
                    {counted(sendsTo(agent.id, whole.nodes), 'Send')}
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
          follow={follow}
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
  follow: number | null;
  onDone: () => void;
}

/**
 * A named agent opened in place: its name, its coding agent and how that
 * runs it, its role, what its conversation starts with, and whom it forks
 * from.
 */
function AgentEditor({
  whole,
  agent,
  codingAgents,
  follow,
  onDone,
}: AgentEditorProps) {
  const [draft, setDraft] = useState<AgentDraft>(() => draftOf(agent));
  const [error, setError] = useState<string | null>(null);
  const add = useAddAgent(whole.workflow);
  const update = useUpdateAgent(whole.workflow);
  const set =
    <K extends keyof AgentDraft>(key: K) =>
    (value: AgentDraft[K]) =>
      setDraft(d => ({...d, [key]: value}));
  /** Its own default is kept as none. */
  const setOwn =
    (key: 'model' | 'effort' | 'forkFromAgentId') => (value: string) =>
      setDraft(d => ({...d, [key]: value === OWN ? null : value}));
  const coding = codingAgents.find(c => c.id === draft.agent);
  const named = agent?.name ?? (draft.name.trim() || null);
  const name = named ?? 'This agent';
  const modes = coding?.modes ?? [];
  const main = modes.slice(0, MAIN_MODES);
  const others = modes.slice(MAIN_MODES);
  let modeSegment = OTHER;
  if (draft.mode === null) modeSegment = OWN;
  else if (main.some(m => m.id === draft.mode)) modeSegment = draft.mode;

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
      hint="tukod's own instructions are always added"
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
        options={withCurrent(codingAgents.map(optionOf), draft.agent)}
        value={draft.agent}
        // Another coding agent has its own modes, models and efforts, and others to fork from.
        onValueChange={value =>
          setDraft(d => ({
            ...d,
            agent: value,
            mode: null,
            model: null,
            effort: null,
            forkFromAgentId: null,
          }))
        }
      />
      <div className="flex flex-col gap-6">
        <Segmented
          label="One agent"
          options={[
            {value: 'item', label: 'per item'},
            {value: 'task', label: 'per task'},
          ]}
          value={draft.scope}
          onValueChange={set('scope')}
        />
        <span className="text-small text-faint">
          Per item runs in that item's folder; per task is shared, with each
          turn tagged with its item.
        </span>
      </div>
      <div className="flex flex-col gap-8">
        <Segmented
          label="Mode"
          options={[
            ...main.map(optionOf),
            ...(others.length > 0 ? [{value: OTHER, label: 'Other'}] : []),
          ]}
          value={modeSegment}
          onValueChange={value => {
            if (value !== OTHER) set('mode')(value);
            else if (modeSegment !== OTHER) set('mode')(others[0]!.id);
          }}
        />
        {modeSegment === OTHER && (
          <Select
            label="Other mode"
            options={withCurrent(others.map(optionOf), draft.mode)}
            value={draft.mode}
            onValueChange={set('mode')}
          />
        )}
      </div>
      <Select
        label="Model"
        options={withCurrent(
          [
            {value: OWN, label: "Default · the coding agent's own"},
            ...(coding?.models ?? []).map(optionOf),
          ],
          draft.model,
        )}
        value={draft.model ?? OWN}
        onValueChange={setOwn('model')}
      />
      <Segmented
        label="Effort"
        options={withCurrent(
          [
            {value: OWN, label: 'Default'},
            ...(coding?.efforts ?? []).map(optionOf),
          ],
          draft.effort,
        )}
        value={draft.effort ?? OWN}
        onValueChange={setOwn('effort')}
      />
      <TextField
        label="Role"
        value={draft.instructions}
        onValueChange={set('instructions')}
        placeholder="You review work items: read the change, run its tests, and say what to fix."
        hint={`What ${named ?? 'this agent'} is for, in its own words. Project, rules, task and item aren't added here: a Send puts them in its message.`}
        multiline
        boxed
      />
      <InstructionsPreview
        whole={whole}
        agent={agent}
        name={name}
        changed={
          agent !== null &&
          draft.instructions.trim() !== agent.instructions.trim()
        }
        follow={follow}
      />
      <Select
        label="Fork from"
        options={[
          {value: OWN, label: 'None · same coding agent only'},
          ...forkChoices(agent, draft.agent, whole).map(a => ({
            value: a.id,
            label: a.name,
          })),
        ]}
        value={draft.forkFromAgentId ?? OWN}
        onValueChange={setOwn('forkFromAgentId')}
        hint="Its session starts from that agent's conversation."
      />
    </ListEditor>
  );
}

interface InstructionsPreviewProps {
  whole: Workflow;
  agent: WorkflowAgent | null;
  name: string;
  /** Its role was changed and isn't saved yet. */
  changed: boolean;
  follow: number | null;
}

/**
 * What the agent's conversation starts with, as saved: tukod's own
 * instructions and its role, nothing else, as its first Send gives them to
 * the followed work item, or as written. An agent no Send goes to is told
 * nothing yet.
 */
function InstructionsPreview({
  whole,
  agent,
  name,
  changed,
  follow,
}: InstructionsPreviewProps) {
  const sendId = agent ? firstSendTo(agent.id, whole.nodes) : null;
  const {data: preview} = usePreviewSend(whole.workflow.id, sendId, follow);
  const title = instructionsPreviewTitle(name);
  if (sendId === null || agent === null) {
    return (
      <PromptPreview
        title={title}
        parts={[
          {
            label: 'No Send goes to it yet',
            text: `${name} is told its instructions on the first Send to it. Pick it in a Send on the canvas to see them here.`,
            empty: true,
          },
        ]}
        defaultOpen={false}
      />
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <PromptPreview
        title={title}
        parts={preview ? instructionsParts(preview, agent) : []}
        defaultOpen={false}
      />
      {changed && (
        <span className="text-small text-faint">
          It shows the role as saved: Save to see your change.
        </span>
      )}
    </div>
  );
}
