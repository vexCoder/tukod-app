// The desktop app's API, kept in memory, for the screens' tests. Each
// procedure keeps the contract the real one does: the same results, the same
// order, and the same refusals with the same words. Agents are replaced by
// saved answers: a test says what the agent does on its next turn.
import type {
  Attention,
  BoardTask,
  ContextReport,
  Chat,
  Column,
  ColumnColor,
  Env,
  EnvFile,
  Fact,
  FileVersion,
  Goal,
  CodeComment,
  Milestone,
  Project,
  ProjectFile,
  Question,
  QueuedMessage,
  RefusedWire,
  RunningSession,
  SessionEvent,
  SessionStatus,
  SessionUpdate,
  Label,
  Task,
  TaskStatus,
  TestCase,
  TextChunk,
  MoveOutcome,
  TaskDiff,
  TaskEvent,
  NodePort,
  NodeTypeInfo,
  Wire,
  Workflow,
  WorkflowAgent,
  WorkflowNode,
  WorkflowProblem,
  WorkItem,
  CodingAgent,
  AppSettings,
  About,
} from '@/lib/api';
import type {SentFile} from '@/utils/sent-files/sent-files';
import type {ApiImplementation, Emit} from './fake-link';
import {foundIn, searchIn, waitingIn} from './fake-search';

export type TaskRecord = Omit<Task, 'key' | 'status'>;

type Places = TaskRecord['scope'];

/**
 * A scope as the backend keeps it: what could break the most first, each
 * place with the number it has in `before`, a new one with the next.
 */
function scopeOf(
  places: ReadonlyArray<Omit<Places[number], 'number'> & {number?: number}>,
  before: Places = [],
): Places {
  const order = ['high', 'medium', 'low'];
  let last = Math.max(0, ...before.map(({number}) => number));
  return places
    .toSorted((a, b) => order.indexOf(a.impact) - order.indexOf(b.impact))
    .map(place => ({
      ...place,
      number:
        before.find(
          was =>
            was.number === place.number ||
            (place.number === undefined &&
              was.scope === place.scope &&
              was.module === place.module),
        )?.number ?? ++last,
    }));
}

/** What is held back for an agent that stopped. */
export type HeldSend = TaskRecord['heldSends'][number];

/** The commit every fake task starts at. */
export const FAKE_BASE = '3f9c2a1e8b7d6c5f4a3b2c1d0e9f8a7b6c5d4e3f';

/** A list of choices from ids and names, as a coding agent offers them. */
const choices = (...pairs: Array<[string, string]>) =>
  pairs.map(([id, name]) => ({id, name}));

/**
 * The coding agents, as the real list gives them when both run and nothing
 * is set in Settings: what each offers, as each says it itself.
 */
export function codingAgents(readAt = new Date()): CodingAgent[] {
  const none = {mode: null, model: null, effort: null, autoCompact: null};
  return [
    {
      id: 'claude-code',
      name: 'Claude Code',
      status: 'ready',
      problem: null,
      options: {
        modes: choices(
          ['default', 'Ask'],
          ['acceptEdits', 'Accept edits'],
          ['plan', 'Plan'],
          ['auto', 'Auto'],
          ['bypassPermissions', 'Bypass permissions'],
        ),
        models: choices(
          ['default', 'Default (recommended)'],
          ['opus', 'Opus'],
          ['fable', 'Fable'],
          ['sonnet', 'Sonnet'],
          ['haiku', 'Haiku'],
          ['claude-opus-5', 'Opus 5'],
          ['claude-opus-5-5', 'Opus 5.5'],
          ['claude-sonnet-5', 'Sonnet 5'],
          ['claude-sonnet-5-5', 'Sonnet 5.5'],
          ['claude-haiku-5', 'Haiku 5'],
        ),
        efforts: choices(
          ['default', 'Default (recommended)'],
          ['low', 'Low'],
          ['medium', 'Medium'],
          ['high', 'High'],
          ['xhigh', 'Extra high'],
          ['max', 'Max'],
        ),
      },
      readAt,
      logins: [
        {id: 'claude-ai-login', name: 'Claude Subscription', description: null},
        {id: 'console-login', name: 'Anthropic Console', description: null},
      ],
      canLogOut: true,
      defaults: {...none},
      version: {
        name: '@agentclientprotocol/claude-agent-acp',
        version: '0.113.0',
      },
    },
    {
      id: 'antigravity',
      name: 'Antigravity',
      status: 'ready',
      problem: null,
      options: {
        modes: choices(
          ['default', 'Default'],
          ['accept-edits', 'Accept edits'],
          ['auto', 'Auto'],
          ['plan', 'Plan'],
        ),
        models: choices(
          ['gemini-4-neon', 'Gemini 4 Neon'],
          ['gemini-4-carbon', 'Gemini 4 Carbon'],
          ['gemini-4-hydrogen', 'Gemini 4 Hydrogen'],
          ['gemini-pro-orchestrator-neon', 'Gemini Pro Orchestrator (Neon)'],
          ['gemini-pro-orchestrator', 'Gemini Pro Orchestrator'],
          ['gemini-pro-orchestrator-argon', 'Gemini Pro Orchestrator (Argon)'],
          ['claude-opus-5-5', 'Claude Opus 5.5'],
          ['claude-sonnet-5-5', 'Claude Sonnet 5.5'],
        ),
        efforts: choices(
          ['low', 'Low'],
          ['medium', 'Medium'],
          ['high', 'High'],
          ['xhigh', 'Extra'],
        ),
      },
      readAt,
      logins: [
        {id: 'oauth-personal', name: 'Log in with Google', description: null},
      ],
      canLogOut: true,
      defaults: {...none},
      version: {name: 'Antigravity ACP Server', version: '1.5.22'},
    },
  ];
}
type SessionRecord = Omit<Chat, 'status' | 'queued' | 'title'>;

/** What a message sent to a session carries. */
interface SentMessage {
  sessionId: string;
  text: string;
  whenBusy?: 'queue' | 'interrupt' | undefined;
  view?: string | undefined;
  images?:
    | Array<{mimeType: string; data: string; name?: string | undefined}>
    | undefined;
  /** Where they are, as `sentFiles.keep` said. */
  files?: string[] | undefined;
  id?: string | undefined;
  question?: {taskId: string; number: number} | undefined;
  answers?: QueuedMessage['answers'];
}

/** A question as an agent, or the person, asks it. */
interface AskedQuestion {
  text: string;
  options?: Array<{label: string; description?: string | null}> | undefined;
  multiple?: boolean | undefined;
}

/** A question's answer in words. */
function saidOf(question: Question): string {
  return [
    ...question.chosenOptions.flatMap(at => question.options[at]?.label ?? []),
    ...(question.customAnswer === null ? [] : [question.customAnswer]),
  ].join(', ');
}

/** Its asker hasn't heard what became of it. */
function isNews(question: Question): boolean {
  if (question.answeredAt === null && question.skippedAt === null) return false;
  const heard = question.answeredAt === null ? '' : saidOf(question);
  return heard !== question.toldAnswer;
}

/** A message that waits for its session's turn to end. */
interface WaitingMessage {
  message: Chat['queued'][number];
  input: SentMessage;
  /** It goes next whatever the chat asked: sent now, or the answers themselves. */
  free: boolean;
  settle: (ended: 'end_turn' | 'cancelled') => void;
}

/** A session's own settings while it leaves every one to Settings. */
const UNSET = {
  mode: null,
  model: null,
  effort: null,
  autoCompact: null,
  told: null,
};

/**
 * The events a task's attention is read from, as the real board reads them:
 * the latest, unless one that says it went on came after.
 */
const STORY_STATES = [
  'move_refused',
  // These mean something else happened since.
  'turn_stuck',
  'work_stopped',
  'loop_stopped',
  'moved',
  'item_started',
  'kept_going',
  'archived',
];

/** Why the one column of its kind can't stop being it, in the real one's words. */
const ONLY_COLUMN = {
  unstarted:
    'A workflow always has one column new tasks start in. Make another column that one first.',
  done: 'A workflow always has one Done column. Make another column that one first.',
};

/** How long the title of a work item made from a comment can get. */
const TITLE_LENGTH = 80;

/** What the agent does on a turn, one step at a time. */
export type AgentStep =
  /** Streams a piece of its message or thought, not yet saved. */
  | {type: 'text'; kind: 'message' | 'thought'; text: string}
  /** A whole message or thought, saved to the log. */
  | {type: 'message' | 'thought'; text: string}
  /** Any other event, saved to the log as it is. */
  | {type: 'event'; event: string; data: unknown}
  /** Asks to run a tool, and waits for the person to answer. */
  | {type: 'permission'; toolCallId: string; title: string};

/** One turn the agent will take: its steps, then it stops. */
interface Turn {
  steps: AgentStep[];
  /** Stays working after its steps until released, if held. */
  held: boolean;
}

/**
 * The workflow new projects start on, as the real one seeds it: To do, In
 * progress, Review, Done.
 */
export const DEFAULT_COLUMNS: Array<
  Pick<Column, 'name' | 'category' | 'color'>
> = [
  {name: 'To do', category: 'unstarted', color: 'gray'},
  {name: 'In progress', category: 'started', color: 'amber'},
  {name: 'Review', category: 'started', color: 'blue'},
  {name: 'Done', category: 'done', color: 'green'},
];

/** Its one named agent. */
export const DEFAULT_AGENTS: Array<
  Omit<
    WorkflowAgent,
    'id' | 'workflowId' | 'position' | 'createdAt' | 'updatedAt'
  >
> = [
  {
    name: 'Build',
    agent: 'claude-code',
    mode: 'auto',
    model: null,
    effort: null,
    instructions:
      "{tukod}\n\n{project}\n\n{rules}\n\n{task}\n\nYou do the task's work items. Check each one the way the project's rules say, and mark the test cases you checked.",
    autoCompact: null,
  },
];

/**
 * Its graph, as the real default's: config and wires name columns by their index in
 * DEFAULT_COLUMNS (`col:1`) and agents by theirs (`agent:0`), made ids when
 * seeded.
 */
export const DEFAULT_NODES: Array<
  Pick<WorkflowNode, 'kind' | 'type' | 'config' | 'x' | 'y'> & {ref: string}
> = [
  {
    ref: 'moved',
    kind: 'event',
    type: 'task_moved',
    config: {},
    x: 0,
    y: 0,
  },
  {
    ref: 'into',
    kind: 'condition',
    type: 'column_is',
    config: {columnIds: ['col:1', 'col:3'], which: 'to'},
    x: 260,
    y: 0,
  },
  {
    ref: 'do-items',
    kind: 'action',
    type: 'send',
    config: {agentId: 'agent:0', text: 'Do the work items of {task.key}.'},
    x: 520,
    y: 0,
  },
  {
    ref: 'hand-over',
    kind: 'action',
    type: 'send',
    config: {
      agentId: 'agent:0',
      text: "The person approved {task.key}. Commit its changes and hand them over the way the project's rules say. If they don't say how, commit them on a new branch named {task.type}/{task.slug} and leave it there.",
    },
    x: 520,
    y: 140,
  },
  {
    ref: 'built',
    kind: 'event',
    type: 'session_finished',
    config: {agentId: 'agent:0'},
    x: 0,
    y: 280,
  },
  {
    ref: 'through',
    kind: 'condition',
    type: 'task_is',
    config: {states: ['idle']},
    x: 260,
    y: 280,
  },
  {
    ref: 'where',
    kind: 'condition',
    type: 'column_is',
    config: {columnIds: ['col:1'], which: 'in'},
    x: 520,
    y: 280,
  },
  {
    ref: 'all-built',
    kind: 'condition',
    type: 'work_items_done',
    config: {},
    x: 780,
    y: 280,
  },
  {
    ref: 'built-on',
    kind: 'action',
    type: 'move',
    config: {
      columnId: 'col:2',
      target: 'this',
      fromColumnId: null,
      number: null,
    },
    x: 1040,
    y: 280,
  },
  {
    ref: 'carry-on',
    kind: 'action',
    type: 'send',
    config: {
      agentId: 'agent:0',
      text: 'Carry on with the rest of the work items.',
    },
    x: 1040,
    y: 420,
  },
  {
    ref: 'moving',
    kind: 'event',
    type: 'before_task_moved',
    config: {},
    x: 0,
    y: 560,
  },
  {
    ref: 'past-doing',
    kind: 'condition',
    type: 'column_is',
    config: {columnIds: ['col:2', 'col:3'], which: 'to'},
    x: 260,
    y: 560,
  },
  {
    ref: 'nothing-left',
    kind: 'condition',
    type: 'work_items_done',
    config: {},
    x: 520,
    y: 560,
  },
  {
    ref: 'block',
    kind: 'action',
    type: 'refuse',
    config: {reason: 'Finish first: {left}'},
    x: 780,
    y: 560,
  },
];

export const DEFAULT_WIRES: Array<{from: string; port: NodePort; to: string}> =
  [
    {from: 'moved', port: 'out', to: 'into'},
    {from: 'into', port: 'col:1', to: 'do-items'},
    {from: 'into', port: 'col:3', to: 'hand-over'},
    {from: 'built', port: 'out', to: 'through'},
    {from: 'through', port: 'idle', to: 'where'},
    {from: 'where', port: 'col:1', to: 'all-built'},
    {from: 'all-built', port: 'yes', to: 'built-on'},
    {from: 'all-built', port: 'no', to: 'carry-on'},
    {from: 'moving', port: 'out', to: 'past-doing'},
    {from: 'past-doing', port: 'col:2', to: 'nothing-left'},
    {from: 'past-doing', port: 'col:3', to: 'nothing-left'},
    {from: 'nothing-left', port: 'no', to: 'block'},
  ];

const event = (
  type: string,
  label: string,
  description: string,
  blanks: string[] = [],
  defaults: Record<string, unknown> = {},
): NodeTypeInfo =>
  ({
    type,
    kind: 'event',
    label,
    description,
    ports: ['out'],
    defaults,
    blanks,
  }) as NodeTypeInfo;
const condition = (
  type: string,
  label: string,
  description: string,
  defaults: Record<string, unknown> = {},
): NodeTypeInfo =>
  ({
    type,
    kind: 'condition',
    label,
    description,
    ports: ['yes', 'no'],
    defaults,
    blanks: [],
  }) as NodeTypeInfo;
/** A switch: out by each choice ticked in it, or else by `other`. */
const choice = (
  type: string,
  label: string,
  description: string,
  defaults: Record<string, unknown>,
): NodeTypeInfo => ({
  ...condition(type, label, description, defaults),
  ports: ['other'],
});
const action = (
  type: string,
  label: string,
  description: string,
  defaults: Record<string, unknown>,
  ports: NodePort[] = ['out'],
): NodeTypeInfo =>
  ({
    type,
    kind: 'action',
    label,
    description,
    ports,
    defaults,
    blanks: [],
  }) as NodeTypeInfo;

/** Every kind of node, as the real catalog has them, in its order. */
export const NODE_TYPES: NodeTypeInfo[] = [
  event('task_created', 'On task created', 'A task is made.', [], {}),
  event(
    'before_task_moved',
    'On before move',
    'A task is about to move, by a drag, an agent or a Move. Its chain may only check things and block the move.',
    ['from', 'to', 'by', 'left'],
    {},
  ),
  event(
    'task_moved',
    'On task moved',
    'A task moved to another column.',
    ['from', 'to', 'by'],
    {},
  ),
  event(
    'session_finished',
    'On agent finished',
    "An agent at a task's work stopped, whatever for: it is through, waits on you, or is paused. Which status? tells which. Only answering a comment doesn't count.",
    ['reply', 'agent'],
    {agentId: null},
  ),
  event(
    'session_stuck',
    'On agent failed',
    "An agent's turn ended with an error, a refusal or a limit.",
    ['reason', 'agent'],
    {agentId: null},
  ),
  event(
    'question_asked',
    'On agent question',
    'An agent asked you a question about a task.',
    ['question', 'agent'],
    {agentId: null},
  ),
  event(
    'comment_added',
    'On comment added',
    'You commented on a task. An agent answers it anyway: this is for anything more.',
    ['comment'],
    {},
  ),
  choice(
    'column_is',
    'Which column?',
    'Goes out by the column the task moved to, moved from, or is in. The ones not ticked go out by Else.',
    {columnIds: [], which: 'in'},
  ),
  condition(
    'moved_by',
    'Moved by?',
    'Who moved it: you, the workflow, or an agent.',
    {by: 'person'},
  ),
  condition(
    'agent_is',
    'From agent?',
    'The agent it came from is one of those you pick.',
    {agentIds: []},
  ),
  choice(
    'task_is',
    'Which status?',
    'Goes out by what the agent it came from is doing, or all of its agents: working, waiting on you, paused, or idle. The ones not ticked go out by Else.',
    {states: ['working', 'waiting', 'paused', 'idle']},
  ),
  condition(
    'work_items_done',
    'Work items done?',
    'All of its work items are done, with none asked to change since.',
    {},
  ),
  condition(
    'test_cases_pass',
    'Test cases passed?',
    "Its work items' test cases are marked passed: all of them, or at least some.",
    {atLeast: null},
  ),
  condition(
    'has_label',
    'Has label?',
    'One of its work items has one of these labels.',
    {labels: []},
  ),
  condition(
    'touches_files',
    'Touches files?',
    'Its changes touch files like one of these, such as src/db/**.',
    {patterns: []},
  ),
  condition(
    'column_has_room',
    'Column has room?',
    'Fewer tasks than this are in a column: a cap on how many run at once.',
    {columnId: null, max: 3},
  ),
  action(
    'send',
    'Send',
    'Tells an agent something about the task, as if you typed it to them.',
    {agentId: null, text: ''},
    ['out'],
  ),
  action(
    'move',
    'Move',
    'Moves a task to a column: this one, the next one waiting in a column, or one by number.',
    {columnId: null, target: 'this', fromColumnId: null, number: null},
    ['out'],
  ),
  action(
    'refuse',
    'Block',
    'Stops the move about to happen, saying why. Only after On before move.',
    {reason: 'Finish first: {left}'},
    [],
  ),
  action(
    'clear_session',
    'Reset',
    "Ends an agent's conversation on the task, so the next message to it starts a new one.",
    {agentId: null},
    ['out'],
  ),
];

/** A node's ways out as it is set: a switch has one for each ticked choice too. */
function portsOf({type, config}: WorkflowNode): NodePort[] {
  const ports = NODE_TYPES.find(t => t.type === type)?.ports ?? [];
  const ticked =
    type === 'column_is'
      ? config.columnIds
      : type === 'task_is'
        ? config.states
        : [];
  return [...(Array.isArray(ticked) ? ticked : []), ...ports];
}

/** A node's settings with the columns and agents they name swapped for these. */
function pointedAt(
  config: Record<string, unknown>,
  ids: ReadonlyMap<string, string>,
): Record<string, unknown> {
  const now = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(now);
    return typeof value === 'string' ? (ids.get(value) ?? value) : value;
  };
  const keys = ['columnId', 'fromColumnId', 'agentId', 'columnIds', 'agentIds'];
  return Object.fromEntries(
    Object.entries(config).map(([key, value]) => [
      key,
      keys.includes(key) ? now(value) : value,
    ]),
  );
}

/** The last part of a path, on Windows or anywhere else. */
function baseName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

/**
 * Whether `path` is `folder` itself or inside it, as Windows compares
 * paths: by letters in any case, either slash.
 */
function isWithin(folder: string, path: string): boolean {
  const plain = (p: string) => p.replaceAll('/', '\\').replace(/\\+$/, '');
  const [within, at] = [plain(folder).toLowerCase(), plain(path).toLowerCase()];
  return at === within || at.startsWith(`${within}\\`);
}

/** A project's key from its name, like TUK from tukod, as the real one makes it. */
function keyFrom(name: string): string {
  const letters = name.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return letters.replace(/^[0-9]+/, '').slice(0, 3) || 'P';
}

/** A task's status, as the real one works it out from its column. */
function statusOf(task: TaskRecord, columns: Column[]): TaskStatus {
  if (task.archivedAt !== null) return 'archived';
  if (task.cancelledAt !== null) return 'cancelled';
  const category = columns.find(c => c.id === task.columnId)?.category;
  if (category === 'done') return 'done';
  return category === 'started' ? 'in_progress' : 'planning';
}

/** Why an agent is stopped, in a few words, as the real one says it. */
function stoppedText(agent: string, {why, message}: HeldSend): string {
  switch (why) {
    case 'failed':
      return `${agent} failed: ${message ?? 'its turn ended early'}`;
    case 'told':
      return `${agent} paused: ${message ?? 'you told it to wait'}`;
    case 'loop':
      return `${agent} stopped: it ${message ?? 'went round too often on its own'}`;
    case 'unanswered':
      return `${agent} stopped: its question was removed`;
    default:
      return message === undefined
        ? `${agent} stopped by you`
        : `${agent} stopped: ${message}`;
  }
}

/** Why nothing can be done with the task anymore; `null` if it can. */
function closedReason(task: TaskRecord): string | null {
  if (task.archivedAt !== null) {
    return "It's archived, and its folder is gone.";
  }
  // One that couldn't be finished is open again.
  if (task.cleaning !== null && task.cleaning.error === null) {
    return task.cleaning.kind === 'archive'
      ? "It's being archived."
      : "It's being deleted.";
  }
  if (task.cancelledAt !== null) return "It's cancelled. Restore it first.";
  return null;
}

/** A work item's title from what was asked: its first line, cut at a word. */
function titleFrom(text: string): string {
  const line = text.split('\n')[0]?.trim() ?? text;
  if (line.length <= TITLE_LENGTH) return line;
  const cut = line.slice(0, TITLE_LENGTH);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 40)).trimEnd()}…`;
}

/** An env as it is listed: not what is in it. */
function listedEnv(env: Env & {files: EnvFile[]}): Env {
  const {files: _, ...listed} = env;
  return listed;
}

/** A version as it is listed: how large it is, not what is in it. */
const sized = ({
  content,
  ...version
}: Omit<FileVersion, 'size'> & {content: string}): FileVersion => ({
  ...version,
  size: content.length,
});

/** By name, ignoring case. */
const byName = <T extends {name: string}>(all: T[]): T[] =>
  [...all].sort((a, b) =>
    a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1,
  );

/** An env's or a version's name, trimmed; refused as the real one does. */
function versionName(name: string, others: Array<{name: string}>): string {
  const trimmed = name.trim();
  if (trimmed === '') throw new Error('It needs a name.');
  const taken = ['Default', ...others.map(o => o.name)].find(
    other => other.toLowerCase() === trimmed.toLowerCase(),
  );
  if (taken !== undefined) {
    throw new Error(`There is already one called "${taken}".`);
  }
  return trimmed;
}

export class FakeBackend {
  private ids = 0;
  /** What `pickFolder` answers next, in order. `null` is a cancel. */
  readonly picks: Array<string | null> = [];
  /** Folders in git repos: their root and branches. */
  readonly repos: Array<{root: string; branches: string[]}> = [];
  readonly projects: Project[] = [];
  readonly facts: Fact[] = [];
  readonly labels: Label[] = [];
  /** What each task needs done first, by id. */
  readonly needs = new Map<string, readonly string[]>();
  /** What tukod found each task has to do with, by id, and why. */
  readonly related = new Map<
    string,
    ReadonlyArray<{id: string; why: string}>
  >();
  /** The envs added, with what is in each. */
  readonly envs: Array<Env & {files: EnvFile[]}> = [];
  /** Each project's own .env files, by its id. Set by a test. */
  readonly ownEnv = new Map<string, EnvFile[]>();
  /** The projects' files, and their versions with what is in each. */
  readonly files: Array<Omit<ProjectFile, 'inProject' | 'versions'>> = [];
  readonly versions: Array<Omit<FileVersion, 'size'> & {content: string}> = [];
  /** What is in the files on this computer, by full path; one with a `\0` isn't text. Set by a test. */
  readonly disk = new Map<string, string>();
  /** The paths git doesn't ignore. Set by a test. */
  readonly kept = new Set<string>();
  readonly workflows: Array<Workflow['workflow']> = [];
  readonly columns: Column[] = [];
  readonly agents: WorkflowAgent[] = [];
  readonly nodes: WorkflowNode[] = [];
  readonly wires: Wire[] = [];
  /**
   * What a Before task moved chain says to a task moving into a column, by
   * column id: a reason refuses it. Set by a test.
   */
  readonly refusals = new Map<string, string>();
  /** Wires a workflow can't have, besides the ones into an event. Set by a test. */
  readonly refusedWires: RefusedWire[] = [];
  /** The Which column? nodes no move starts the chain of. Set by a test. */
  readonly onlyIsIn: string[] = [];
  /** What each task changed, by its id. Set by a test. */
  readonly diffs = new Map<string, TaskDiff>();
  /** What only a task's folder has, by task id: lost once it is archived or deleted. Set by a test. */
  readonly leftovers = new Map<
    string,
    {uncommitted?: string[]; commitsOnNoBranch?: string[]}
  >();
  /** Archiving and deleting wait for this. Set by a test. */
  cleanHeld: Promise<void> = Promise.resolve();
  /** Why no task can be archived or deleted. Set by a test. */
  cleanFails: string | null = null;
  /** The files' text the diffs name, by blob. Set by a test. */
  readonly blobs = new Map<string, string>();
  readonly tasks: TaskRecord[] = [];
  readonly questions: Question[] = [];
  readonly milestones: Milestone[] = [];
  readonly codeComments: CodeComment[] = [];
  readonly goals: Goal[] = [];
  readonly workItems: WorkItem[] = [];
  readonly testCases: TestCase[] = [];
  readonly sessions: SessionRecord[] = [];
  readonly events: SessionEvent[] = [];
  /**
   * The coding agents: whether each runs, what it offers and its defaults.
   * A test changes them as an agent would, like signing it out.
   */
  readonly codingAgents: CodingAgent[] = codingAgents();
  /** tukod's own settings, as saved: `null` is not set, so its default applies. */
  readonly settings: {
    theme: AppSettings['theme'] | null;
    textSize: AppSettings['textSize'] | null;
    codeFont: AppSettings['codeFont'] | null;
    diffFont: AppSettings['diffFont'];
    reduceMotion: boolean | null;
    worktreeRoot: string | null;
  } = {
    theme: null,
    textSize: null,
    codeFont: null,
    diffFont: null,
    reduceMotion: null,
    worktreeRoot: null,
  };
  /** tukod's own folder for tasks' folders, as `%APPDATA%\tukod\worktrees` is. */
  readonly defaultWorktreeRoot =
    'C:\\Users\\you\\AppData\\Roaming\\tukod\\worktrees';
  /** Folders tukod can't write to. Set by a test. */
  readonly unwritable = new Set<string>();
  /** tukod itself, as About shows it. */
  readonly about: About = {
    version: '0.1.0',
    databasePath: 'C:\\Users\\you\\AppData\\Roaming\\tukod\\tukod.db',
    homeDir: 'C:\\Users\\you\\AppData\\Roaming\\tukod',
  };
  /** The files shown in their folder, in order. */
  readonly shownInFolder: string[] = [];
  /** The files kept to send with messages and comments. */
  sentFiles: SentFile[] = [];
  /** Logins waiting on the person in the browser, by coding agent. */
  private readonly loggingIn = new Map<
    string,
    {resolve: () => void; reject: (error: Error) => void}
  >();
  /** What a session's agent says fills its context; `null` as one that can't say. */
  context: ContextReport | null = {
    model: 'claude-opus-5-5',
    used: 538_400,
    size: 1_000_000,
    rows: [
      {name: 'System prompt', tokens: 4_100, kind: 'used'},
      {name: 'Messages', tokens: 534_300, kind: 'used'},
      {name: 'Free space', tokens: 428_600, kind: 'free'},
      {name: 'Autocompact buffer', tokens: 33_000, kind: 'buffer'},
    ],
    details: [],
  };

  /** What the window was asked to do, in order. */
  readonly windowCalls: string[] = [];
  /** Every call made, by path, with its input, in order. */
  readonly calls: Array<{path: string; input: unknown}> = [];

  private readonly status = new Map<
    string,
    {status: SessionStatus; queued: Chat['queued']}
  >();
  /** The messages that wait for their session's turn to end, in order. */
  private readonly waiting = new Map<string, WaitingMessage[]>();
  /** Which of its turns each session is on, to tell one that was stopped. */
  private readonly turnsBegun = new Map<string, number>();
  private readonly turns = new Map<string, Turn[]>();
  private readonly releases = new Map<string, () => void>();
  private readonly toldViews = new Map<string, string>();
  /** The message or thought streaming in now, by session. */
  private readonly drafts = new Map<string, TextChunk>();
  private readonly permissions = new Map<
    string,
    (decision: 'allow' | 'reject') => void
  >();
  private readonly sessionWatchers = new Map<
    string,
    Set<Emit<SessionUpdate>>
  >();
  /** The sessions running, by when each started: a Map keeps that order. */
  private readonly running = new Map<string, 'working' | 'waiting'>();
  private readonly runningWatchers = new Set<Emit<RunningSession[]>>();
  /** Who hears a workflow changed other than from its editor. */
  private readonly workflowWatchers = new Set<Emit<string>>();
  private readonly projectWatchers = new Set<Emit<string>>();
  private readonly boardWatchers = new Map<string, Set<Emit<BoardTask[]>>>();

  /** The API, procedure by procedure, as the screens call it. */
  readonly api: ApiImplementation;

  constructor() {
    this.seedWorkflow('Default');
    this.api = this.implementation();
  }

  // Setting up what a test starts from.

  /** A folder that is a git repo with these branches. */
  addRepo(root: string, branches: string[] = ['main', 'dev']): void {
    this.repos.push({root, branches});
  }

  /**
   * The coding agent needs its login, as the real list says it: it runs,
   * but can't say what it offers.
   */
  signOut(agentId: string): void {
    Object.assign(this.codingAgent(agentId), {
      status: 'login',
      problem: 'Authentication required',
      options: null,
      readAt: null,
    });
  }

  /** The person finished logging in in the browser: the agent runs again. */
  finishLogin(agentId: string): void {
    const agent = this.codingAgent(agentId);
    const fresh = codingAgents().find(a => a.id === agentId)!;
    Object.assign(agent, {
      status: 'ready',
      problem: null,
      options: fresh.options,
      readAt: new Date(),
    });
    this.loggingIn.get(agentId)?.resolve();
    this.loggingIn.delete(agentId);
  }

  /** The login didn't finish: it fails with what the agent printed. */
  failLogin(agentId: string, said: string): void {
    this.loggingIn.get(agentId)?.reject(new Error(said));
    this.loggingIn.delete(agentId);
  }

  /** A project, as if added from a repo. */
  addProject(fields: Partial<Project> & Pick<Project, 'name'>): Project {
    const project: Project = {
      id: this.id('project'),
      key: keyFrom(fields.name),
      path: `W:\\work\\${fields.name}`,
      folders: [],
      baseBranch: 'dev',
      workflowId: this.workflows[0]?.id ?? null,
      ...this.stamps(),
      ...fields,
    };
    this.projects.push(project);
    return project;
  }

  /** A workflow with the default columns, agent and graph. */
  seedWorkflow(name: string): Workflow {
    const workflow = {id: this.id('workflow'), name, ...this.stamps()};
    this.workflows.push(workflow);
    const refs = new Map<string, string>();
    DEFAULT_COLUMNS.forEach((column, position) => {
      const made: Column = {
        id: this.id('column'),
        workflowId: workflow.id,
        position: position + 1,
        ...column,
        ...this.stamps(),
      };
      refs.set(`col:${position}`, made.id);
      this.columns.push(made);
    });
    DEFAULT_AGENTS.forEach((agent, position) => {
      const made: WorkflowAgent = {
        id: this.id('agent'),
        workflowId: workflow.id,
        position: position + 1,
        ...agent,
        ...this.stamps(),
      };
      refs.set(`agent:${position}`, made.id);
      this.agents.push(made);
    });
    const nodeIds = new Map<string, string>();
    for (const {ref, ...node} of DEFAULT_NODES) {
      const config = pointedAt(node.config, refs);
      const made: WorkflowNode = {
        id: this.id('node'),
        workflowId: workflow.id,
        ...node,
        config,
        ...this.stamps(),
      };
      nodeIds.set(ref, made.id);
      this.nodes.push(made);
    }
    for (const wire of DEFAULT_WIRES) {
      this.wires.push({
        id: this.id('wire'),
        workflowId: workflow.id,
        fromNodeId: nodeIds.get(wire.from)!,
        fromPort: refs.get(wire.port) ?? wire.port,
        toNodeId: nodeIds.get(wire.to)!,
        ...this.stamps(),
      });
    }
    return this.workflowOf(workflow.id);
  }

  /** The agent's next turn in the session: these steps, then it stops. */
  agentWill(sessionId: string, ...steps: AgentStep[]): void {
    this.queueTurn(sessionId, {steps, held: false});
  }

  /** The agent's next turn: these steps, then it keeps working until released. */
  /** Asking for the coding agents waits until `releaseAgents`, as while they start. */
  holdAgents(): void {
    this.agentsStarted = new Promise(resolve => {
      this.startAgents = resolve;
    });
  }

  /** The coding agents have started: what asked for them, and asks after, hears. */
  releaseAgents(): void {
    this.startAgents?.();
    this.agentsStarted = null;
  }

  private agentsStarted: Promise<void> | null = null;
  private startAgents: (() => void) | null = null;

  agentHolds(sessionId: string, ...steps: AgentStep[]): void {
    this.queueTurn(sessionId, {steps, held: true});
  }

  /** Ends a held turn. */
  release(sessionId: string): void {
    this.releases.get(sessionId)?.();
  }

  /** Something the agent does now, outside a turn the person started. */
  /** Says a workflow changed other than from its editor, as a chat's tools do. */
  workflowChanged(workflowId: string): void {
    // A copy, so a watcher that stops while it is told doesn't change who hears.
    for (const emit of Array.from(this.workflowWatchers)) emit(workflowId);
  }

  /** Says an agent's tools changed the project's facts or labels. */
  detailsChanged(projectId: string): void {
    // A copy, so a watcher that stops while it is told doesn't change who hears.
    for (const emit of Array.from(this.projectWatchers)) emit(projectId);
  }

  agentDoes(sessionId: string, step: AgentStep): void {
    void this.runStep(sessionId, step);
  }

  /** Changes a work item as the board's agents would, and tells the board. */
  changeWorkItem(
    taskId: string,
    number: number,
    changes: Partial<WorkItem>,
  ): void {
    Object.assign(this.workItem(taskId, number), changes, {
      updatedAt: new Date(),
    });
    this.boardChanged(taskId);
  }

  /** Changes a task as the runner would, and tells the board. */
  changeTask(taskId: string, changes: Partial<TaskRecord>): void {
    Object.assign(this.task(taskId), changes, {updatedAt: new Date()});
    this.boardChanged(taskId);
  }

  /**
   * What the task changed so far, as `git diff` prints it, and which work
   * items changed which lines of it. `live` while its folder is still there.
   * The board isn't told: what made the change, like an agent's turn, does
   * that.
   */
  setDiff(
    taskId: string,
    patch: string,
    more: Partial<Pick<TaskDiff, 'live' | 'binaries' | 'files'>> = {},
  ): void {
    this.diffs.set(taskId, {
      patch,
      live: true,
      base: {branch: this.task(taskId).fromBranch, commit: FAKE_BASE},
      binaries: [],
      files: [],
      ...more,
    });
  }

  /**
   * A named agent's session for a task, as the workflow's first message to
   * it makes one: Build's unless another of the board's agents is named.
   */
  addAgentSession(taskId: string, agentName = 'Build'): Chat {
    const task = this.task(taskId);
    const session: SessionRecord = {
      id: this.id('session'),
      projectId: task.projectId,
      taskId,
      story: false,
      agentId: this.agentNamed(task, agentName)?.id ?? null,
      agent: 'claude-code',
      agentSessionId: null,
      clearedAt: null,
      ...UNSET,
      ...this.stamps(),
    };
    this.sessions.push(session);
    this.boardChanged(taskId);
    return this.chatOf(session);
  }

  /**
   * An agent turns the task's work item on, as with its tool: it is active,
   * and the task's story says so. Its session is the agent's, made if it has
   * none yet.
   */
  startItem(taskId: string, number: number, agentName = 'Build'): Chat {
    const item = this.workItem(taskId, number);
    const session = this.sessionFor(taskId, agentName);
    item.status = 'active';
    this.taskSays(
      taskId,
      'item_started',
      {
        number,
        title: item.title,
        agent: agentName,
        sessionId: session.id,
        request: item.request,
      },
      number,
    );
    return this.chatOf(session);
  }

  /** The agent is through with the active work item, and says what it did. */
  finishItem(taskId: string, number: number, outcome = 'Done.'): void {
    const item = this.workItem(taskId, number);
    item.status = 'done';
    item.request = null;
    item.outcome = outcome;
    this.taskSays(
      taskId,
      'item_finished',
      {number, title: item.title, outcome},
      number,
    );
  }

  /** Something the board logs in the task's story, about a work item if one is given. */
  taskSays(taskId: string, type: string, data: unknown, number?: number): void {
    this.log(
      this.storyOf(this.task(taskId)),
      type,
      data,
      number === undefined ? null : this.workItem(taskId, number).id,
    );
    this.boardChanged(taskId);
  }

  /** The task is archived: its agents are stopped, and its folder is gone. */
  archive(taskId: string): void {
    this.stopWork(taskId);
    this.changeTask(taskId, {
      archivedAt: new Date(),
      worktreePath: null,
      cleaning: null,
    });
    this.taskSays(taskId, 'archived', {});
  }

  /** Archives or deletes a task, waiting for `cleanHeld`, or failing with `cleanFails`. */
  private async clean(id: string, kind: 'archive' | 'delete'): Promise<void> {
    const task = this.task(id);
    this.changeTask(id, {cleaning: {kind, error: null}});
    await this.cleanHeld;
    if (this.cleanFails !== null) {
      this.changeTask(id, {cleaning: {kind, error: this.cleanFails}});
      throw new Error(this.cleanFails);
    }
    if (kind === 'archive') {
      this.archive(id);
      return;
    }
    this.stopWork(id);
    this.remove(this.tasks, task);
    this.projectChanged(task.projectId);
  }

  /** Sets what a session is doing, as its agent would. */
  setStatus(sessionId: string, status: SessionStatus): void {
    const queued = (this.waiting.get(sessionId) ?? []).map(w => w.message);
    this.status.set(sessionId, {status, queued});
    this.emitSession(sessionId, {type: 'status', status, queued});
    this.runningChanged(sessionId, status);
    const session = this.session(sessionId);
    if (session.taskId !== null) this.boardChanged(session.taskId);
  }

  /**
   * What the runner logs in a task's story when an event's chain ran for it:
   * the event, and the nodes it went through in order.
   */
  workflowRan(taskId: string, event: string, nodeIds: string[]): void {
    this.taskSays(taskId, 'workflow_ran', {event, nodes: nodeIds});
  }

  /** The workflow told one of the task's named agents something, as the runner does. */
  workflowSent(
    taskId: string,
    nodeId: string | null,
    text: string,
    {
      agentName = 'Build',
      event = 'task_moved',
    }: {
      agentName?: string;
      /** What set it off: `comment_added` for a comment passed on. */
      event?: string;
    } = {},
  ): Chat {
    const session = this.sessionFor(taskId, agentName);
    this.task(taskId).lastAgentId = session.agentId;
    this.log(session.id, 'prompt', {
      text,
      source: {from: 'Workflow', ...(nodeId !== null && {nodeId})},
      cause: {event, byPerson: event === 'comment_added'},
    });
    return this.chatOf(this.session(session.id));
  }

  /** The named agent's session for the task; a cleared one is over, so it gets a new one. */
  private sessionFor(taskId: string, agentName: string): SessionRecord {
    const agentId = this.agentNamed(this.task(taskId), agentName)?.id ?? null;
    const found = this.sessions.find(
      s =>
        s.taskId === taskId &&
        !s.story &&
        s.agentId === agentId &&
        s.clearedAt === null,
    );
    return found ?? this.session(this.addAgentSession(taskId, agentName).id);
  }

  /**
   * A Start a new conversation of the board ended a named agent's conversation for the
   * task, as the runner does: the session is cleared, so the board no longer
   * shows it, and the task's story says so. Nothing if it has none.
   */
  clearSession(taskId: string, agentName = 'Build'): void {
    const agent = this.agentNamed(this.task(taskId), agentName);
    const session = this.sessions.find(
      s =>
        s.taskId === taskId &&
        !s.story &&
        s.agentId === (agent?.id ?? null) &&
        s.clearedAt === null,
    );
    if (!session) return;
    session.clearedAt = new Date();
    this.taskSays(taskId, 'session_cleared', {agent: agentName});
  }

  /**
   * A loop the runner stopped at a Send after its rounds, holding back what
   * it would have sent, as the real one does.
   */
  stopLoop(taskId: string, nodeId: string, rounds = 5): void {
    const node = this.nodes.find(n => n.id === nodeId);
    const agentId =
      typeof node?.config.agentId === 'string' ? node.config.agentId : '';
    this.holdBack(taskId, {
      nodeId,
      agentId,
      text: typeof node?.config.text === 'string' ? node.config.text : '',
      event: 'session_finished',
      why: 'loop',
      message: `went round ${rounds} times on its own`,
    });
    this.taskSays(taskId, 'loop_stopped', {
      agent: this.agents.find(a => a.id === agentId)?.name ?? '',
      rounds,
    });
  }

  /** Holds something back for an agent, which is stopped until it is told to go on. */
  holdBack(taskId: string, held: Omit<HeldSend, 'at'>): void {
    const task = this.task(taskId);
    task.heldSends = [
      ...task.heldSends.filter(h => h.agentId !== held.agentId),
      {...held, at: new Date().toISOString()},
    ];
    this.boardChanged(taskId);
  }

  private agentNamed(task: TaskRecord, name: string) {
    return this.boardOf(task.projectId)?.agents.find(a => a.name === name);
  }

  // The API.

  private implementation(): ApiImplementation {
    const calls = this.calls;
    // Each call is recorded, then answered a turn later. As over IPC, what
    // goes each way is a copy: the screens never hold what the backend keeps.
    const call =
      <I, O>(path: string, run: (input: I) => O | Promise<O>) =>
      async (input: I): Promise<O> => {
        calls.push({path, input});
        await Promise.resolve();
        return structuredClone(await run(structuredClone(input)));
      };
    return {
      dialogs: {
        pickFolder: call(
          'dialogs.pickFolder',
          () => this.picks.shift() ?? null,
        ),
        pickFile: call('dialogs.pickFile', () => this.picks.shift() ?? null),
      },
      window: {
        minimize: call('window.minimize', () => {
          this.windowCalls.push('minimize');
        }),
        toggleMaximize: call('window.toggleMaximize', () => {
          this.windowCalls.push('toggleMaximize');
        }),
        close: call('window.close', () => {
          this.windowCalls.push('close');
        }),
      },
      projects: {
        watchChanges: (_input, emit) => {
          this.calls.push({path: 'projects.watchChanges', input: undefined});
          this.projectWatchers.add(emit);
          return () => this.projectWatchers.delete(emit);
        },
        inspectFolder: call('projects.inspectFolder', ({folder}) =>
          this.inspect(folder),
        ),
        addProject: call('projects.addProject', input => {
          const {root, branches} = this.inspect(input.folder);
          if (
            input.baseBranch !== undefined &&
            !branches.includes(input.baseBranch)
          ) {
            throw new Error(`${root} has no branch "${input.baseBranch}".`);
          }
          // As the real one: without a word, the branch the repo is on, which
          // here is its first.
          return this.newProject({
            ...input,
            folder: root,
            baseBranch: input.baseBranch ?? branches[0] ?? 'main',
          });
        }),
        createProject: call('projects.createProject', input => {
          if (this.repoOf(input.folder)) {
            throw new Error(
              `${input.folder} is already in a git repo. Add it instead.`,
            );
          }
          // On git's own default branch without one, as the real one.
          const baseBranch = input.baseBranch ?? 'main';
          this.addRepo(input.folder, [baseBranch]);
          return this.newProject({...input, baseBranch});
        }),
        listProjects: call('projects.listProjects', () => [...this.projects]),
        getProject: call(
          'projects.getProject',
          ({id}) => this.projects.find(p => p.id === id) ?? null,
        ),
        updateProject: call('projects.updateProject', ({id, ...edit}) => {
          const project = this.project(id);
          if (edit.name !== undefined) {
            if (edit.name.trim() === '')
              throw new Error('A project needs a name.');
            project.name = edit.name.trim();
          }
          if (edit.folders !== undefined) project.folders = [...edit.folders];
          project.updatedAt = new Date();
        }),
        removeProject: call('projects.removeProject', ({id}) => {
          this.project(id);
          for (const task of this.tasks.filter(t => t.projectId === id)) {
            this.remove(this.tasks, task);
          }
          for (const session of this.sessions.filter(s => s.projectId === id)) {
            this.remove(this.sessions, session);
          }
          this.remove(this.projects, this.project(id));
        }),
        facts: {
          listFacts: call('projects.facts.listFacts', ({projectId}) => {
            this.project(projectId);
            // Copies, as IPC sends them: the cache never holds the backend's own.
            return this.facts
              .filter(f => f.projectId === projectId)
              .sort((a, b) => a.position - b.position)
              .map(f => ({...f, labelIds: [...f.labelIds]}));
          }),
          setFact: call('projects.facts.setFact', ({projectId, ...given}) => {
            if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*$/.test(given.key)) {
              throw new Error(
                `"${given.key}" is not a fact key. Use lower-case words, digits and hyphens, joined by dots, like glance.language.`,
              );
            }
            const input = {
              ...given,
              label: given.label.trim(),
              value: given.value.trim(),
            };
            this.project(projectId);
            if (input.label === '') throw new Error('A fact needs a name.');
            const old = this.facts.find(
              f => f.projectId === projectId && f.key === input.key,
            );
            const labelIds = [...(input.labelIds ?? [])];
            if (old) {
              Object.assign(old, {
                label: input.label,
                value: input.value,
                labelIds,
                updatedAt: new Date(),
              });
              return {...old, labelIds: [...old.labelIds]};
            }
            const fact: Fact = {
              id: this.id('fact'),
              projectId,
              key: input.key,
              label: input.label,
              value: input.value,
              labelIds,
              position:
                Math.max(
                  0,
                  ...this.facts
                    .filter(f => f.projectId === projectId)
                    .map(f => f.position),
                ) + 1,
              ...this.stamps(),
            };
            this.facts.push(fact);
            return {...fact, labelIds: [...fact.labelIds]};
          }),
          removeFact: call('projects.facts.removeFact', ({projectId, key}) => {
            const at = this.facts.findIndex(
              f => f.projectId === projectId && f.key === key,
            );
            if (at < 0) throw new Error(`The project has no fact "${key}".`);
            this.facts.splice(at, 1);
          }),
        },
        labels: {
          listLabels: call('projects.labels.listLabels', ({projectId}) => {
            this.project(projectId);
            return this.labels
              .filter(t => t.projectId === projectId)
              .map(t => ({...t}));
          }),
          addLabel: call('projects.labels.addLabel', ({projectId, name}) => {
            this.project(projectId);
            const label: Label = {
              id: this.id('label'),
              projectId,
              name: this.labelName(projectId, name),
              ...this.stamps(),
            };
            this.labels.push(label);
            return {...label};
          }),
          renameLabel: call('projects.labels.renameLabel', ({id, name}) => {
            const label = this.label(id);
            label.name = this.labelName(label.projectId, name, id);
            label.updatedAt = new Date();
          }),
          removeLabel: call('projects.labels.removeLabel', ({id}) => {
            this.label(id);
            this.labels.splice(
              this.labels.findIndex(t => t.id === id),
              1,
            );
            for (const fact of this.facts) {
              fact.labelIds = fact.labelIds.filter(t => t !== id);
            }
            for (const item of this.workItems) {
              item.labelIds = item.labelIds.filter(t => t !== id);
            }
          }),
        },
        envs: {
          listEnvs: call('projects.envs.listEnvs', ({projectId}) => {
            this.project(projectId);
            return byName(this.envs.filter(e => e.projectId === projectId)).map(
              listedEnv,
            );
          }),
          readEnv: call('projects.envs.readEnv', ({projectId, id}) =>
            this.envFiles(projectId, id),
          ),
          addEnv: call(
            'projects.envs.addEnv',
            ({projectId, name, copyOf, text = ''}) => {
              const own = this.envFiles(projectId, null);
              const env = {
                id: this.id('env'),
                projectId,
                name: versionName(
                  name,
                  this.envs.filter(e => e.projectId === projectId),
                ),
                files:
                  copyOf === undefined
                    ? [{path: own[0]?.path ?? '.env', text}]
                    : structuredClone(this.envFiles(projectId, copyOf)),
                ...this.stamps(),
              };
              this.envs.push(env);
              return listedEnv(env);
            },
          ),
          renameEnv: call('projects.envs.renameEnv', ({id, name}) => {
            const env = this.env(id);
            env.name = versionName(
              name,
              this.envs.filter(
                e => e.projectId === env.projectId && e.id !== id,
              ),
            );
          }),
          saveEnv: call('projects.envs.saveEnv', ({id, files}) => {
            this.env(id).files = files;
          }),
          removeEnv: call('projects.envs.removeEnv', ({id}) => {
            const env = this.env(id);
            this.refuseInUse(env.name, task => task.envId === id);
            this.remove(this.envs, env);
          }),
        },
        files: {
          listFiles: call('projects.files.listFiles', ({projectId}) => {
            this.project(projectId);
            return this.files
              .filter(f => f.projectId === projectId)
              .sort((a, b) => (a.path < b.path ? -1 : 1))
              .map(file => this.projectFile(file.id));
          }),
          addFile: call(
            'projects.files.addFile',
            ({projectId, path: typed}) => {
              const project = this.project(projectId);
              // As the real one: from the project's folder, with /.
              const path = typed
                .trim()
                .replace(`${project.path}\\`, '')
                .replaceAll('\\', '/');
              if (path === '' || path.startsWith('..') || path.includes(':')) {
                throw new Error(
                  `"${typed}" isn't a file in the project's folder.`,
                );
              }
              if (/(^|\/)\.env(\.|$)/.test(path)) {
                throw new Error(`${path} is on the Env page.`);
              }
              if (
                this.files.some(
                  f => f.projectId === projectId && f.path === path,
                )
              ) {
                throw new Error(`${path} is already here.`);
              }
              if (this.kept.has(path)) {
                throw new Error(
                  `Git doesn't ignore ${path}, so another version of it would show as a change of the task. Add it to .gitignore first.`,
                );
              }
              const file = {
                id: this.id('file'),
                projectId,
                path,
                ...this.stamps(),
              };
              this.files.push(file);
              return this.projectFile(file.id);
            },
          ),
          removeFile: call('projects.files.removeFile', ({id}) => {
            for (const version of this.versions.filter(v => v.fileId === id)) {
              this.refuseVersionInUse(version);
            }
            for (const version of this.versions.filter(v => v.fileId === id)) {
              this.remove(this.versions, version);
            }
            this.remove(this.files, this.file(id));
          }),
          addVersion: call(
            'projects.files.addVersion',
            ({fileId, name, source}) => {
              const version = {
                id: this.id('version'),
                fileId,
                name: versionName(
                  name,
                  this.versions.filter(v => v.fileId === fileId),
                ),
                content:
                  'upload' in source
                    ? this.onDisk(source.upload)
                    : this.versionContent(fileId, source.copyOf),
                ...this.stamps(),
              };
              this.versions.push(version);
              return sized(version);
            },
          ),
          renameVersion: call('projects.files.renameVersion', ({id, name}) => {
            const version = this.version(id);
            version.name = versionName(
              name,
              this.versions.filter(
                v => v.fileId === version.fileId && v.id !== id,
              ),
            );
          }),
          saveVersion: call('projects.files.saveVersion', ({id, content}) => {
            this.version(id).content =
              'upload' in content ? this.onDisk(content.upload) : content.text;
          }),
          readVersion: call('projects.files.readVersion', ({fileId, id}) => {
            const content = this.versionContent(fileId, id);
            return {
              text: content.includes('\0') ? null : content,
              size: content.length,
            };
          }),
          removeVersion: call('projects.files.removeVersion', ({id}) => {
            const version = this.version(id);
            this.refuseVersionInUse(version);
            this.remove(this.versions, version);
          }),
        },
      },
      settings: {
        getSettings: call('settings.getSettings', () => this.appSettings()),
        updateLook: call('settings.updateLook', changes => {
          for (const [key, value] of Object.entries(changes)) {
            if (value !== undefined) {
              Object.assign(this.settings, {[key]: value});
            }
          }
          return this.appSettings();
        }),
        setWorktreeRoot: call('settings.setWorktreeRoot', ({path}) => {
          // As the real one: a folder in a project, or one tukod can't
          // write to, is refused, and nothing changes.
          if (path !== null) {
            if (this.projects.some(p => isWithin(p.path, path))) {
              throw new Error('Pick a folder outside your projects.');
            }
            if (this.unwritable.has(path)) {
              throw new Error("tukod can't write to that folder.");
            }
          }
          this.settings.worktreeRoot = path;
          return this.appSettings();
        }),
      },
      about: {
        about: call('about.about', () => this.about),
        showDatabase: call('about.showDatabase', () => {
          this.shownInFolder.push(this.about.databasePath);
        }),
      },
      sentFiles: {
        keep: call('sentFiles.keep', ({ownerId, name, data}) => {
          const path = `C:\\tukod\\sent-files\\${ownerId}\\${this.id('sent')}\\${name}`;
          const file = {name, path, size: atob(data).length};
          this.sentFiles.push(file);
          return file;
        }),
        drop: call('sentFiles.drop', ({path}) => {
          this.sentFilesAt([path]);
          this.sentFiles = this.sentFiles.filter(f => f.path !== path);
        }),
        show: call('sentFiles.show', ({path}) => {
          this.sentFilesAt([path]);
          this.shownInFolder.push(path);
        }),
      },
      codingAgents: {
        listAgents: call('codingAgents.listAgents', async input => {
          await this.agentsStarted;
          // Asked afresh, each agent that runs says again what it offers.
          if (input?.fresh) {
            for (const agent of this.codingAgents) {
              if (agent.status === 'ready') agent.readAt = new Date();
            }
          }
          return this.codingAgents.map(agent => ({
            ...agent,
            defaults: {...agent.defaults},
          }));
        }),
        login: call('codingAgents.login', ({agent: agentId, method}) => {
          // As the real one: a way the agent lists, then it waits on the
          // person in the browser until a test finishes or fails it.
          const agent = this.codingAgent(agentId);
          if (!agent.logins.some(l => l.id === method)) {
            throw new Error(`No login ${method}`);
          }
          return new Promise<void>((resolve, reject) =>
            this.loggingIn.set(agentId, {resolve, reject}),
          );
        }),
        logout: call('codingAgents.logout', ({agent: agentId}) => {
          if (!this.codingAgent(agentId).canLogOut) {
            throw new Error("This agent can't be logged out of from tukod.");
          }
          this.signOut(agentId);
        }),
        setDefaults: call(
          'codingAgents.setDefaults',
          ({agent: agentId, ...changes}) => {
            const agent = this.codingAgents.find(a => a.id === agentId);
            if (!agent) {
              throw new Error(`tukod knows no coding agent "${agentId}".`);
            }
            for (const [key, value] of Object.entries(changes)) {
              if (value !== undefined) {
                Object.assign(agent.defaults, {[key]: value});
              }
            }
          },
        ),
      },
      search: {
        search: call('search.search', ({words, projectId}) =>
          searchIn(this, words, projectId),
        ),
        listWaiting: call('search.listWaiting', ({projectId}) =>
          waitingIn(this, projectId),
        ),
        listFound: call('search.listFound', ({ids}) => foundIn(this, ids)),
      },
      sessions: {
        getProjectSession: call('sessions.getProjectSession', ({projectId}) => {
          const chats = this.chatsOf(projectId);
          return chats.at(-1) ?? this.newChat(projectId);
        }),
        listProjectSessions: call(
          'sessions.listProjectSessions',
          ({projectId}) => this.chatsOf(projectId),
        ),
        createProjectSession: call(
          'sessions.createProjectSession',
          ({projectId, agent}) => this.newChat(projectId, agent),
        ),
        updateChat: call('sessions.updateChat', ({sessionId, ...changes}) => {
          // As the real one: only a chat, and its agent only until it starts.
          const session = this.session(sessionId);
          if (session.taskId !== null) {
            throw new Error(
              `Session ${sessionId} is a task's, not one of the project's chats.`,
            );
          }
          if (
            changes.agent !== undefined &&
            changes.agent !== session.agent &&
            session.agentSessionId !== null
          ) {
            throw new Error(
              'This chat has started with its coding agent. Start a new chat for another one.',
            );
          }
          for (const [key, value] of Object.entries(changes)) {
            if (value !== undefined) Object.assign(session, {[key]: value});
          }
          session.updatedAt = new Date();
        }),
        sendMessage: call('sessions.sendMessage', input => this.send(input)),
        removeSession: call('sessions.removeSession', ({sessionId}) => {
          // As the real one: only a chat, its turn stopped first, its log gone.
          const session = this.session(sessionId);
          if (session.taskId !== null) {
            throw new Error(
              `Session ${sessionId} is a task's, not one of the project's chats.`,
            );
          }
          this.stop(sessionId);
          this.sessions.splice(this.sessions.indexOf(session), 1);
          for (let at = this.events.length - 1; at >= 0; at -= 1) {
            if (this.events[at]!.sessionId === sessionId) {
              this.events.splice(at, 1);
            }
          }
        }),
        stopSession: call('sessions.stopSession', ({sessionId}) => {
          this.stop(sessionId);
        }),
        sendQueuedNow: call(
          'sessions.sendQueuedNow',
          ({sessionId, messageId}) => {
            const found = this.takeWaiting(sessionId, messageId);
            if (!found) return;
            const rest = this.waiting.get(sessionId) ?? [];
            this.waiting.set(sessionId, [{...found, free: true}, ...rest]);
            if (this.statusOf(sessionId).status === 'idle') {
              this.next(sessionId);
            } else this.endTurn(sessionId);
          },
        ),
        removeQueued: call(
          'sessions.removeQueued',
          ({sessionId, messageId}) => {
            const found = this.takeWaiting(sessionId, messageId);
            this.setStatus(sessionId, this.statusOf(sessionId).status);
            found?.settle('cancelled');
          },
        ),
        stopAllSessions: call('sessions.stopAllSessions', () => {
          for (const session of this.sessions) this.stop(session.id);
        }),
        listRunning: call('sessions.listRunning', () => this.runningNow()),
        watchRunning: (_input, emit) => {
          this.calls.push({path: 'sessions.watchRunning', input: undefined});
          emit(structuredClone(this.runningNow()));
          this.runningWatchers.add(emit);
          return () => this.runningWatchers.delete(emit);
        },
        readContext: call('sessions.readContext', ({sessionId}) => {
          this.session(sessionId);
          // As the real one, the agent's answer is kept in the log.
          if (this.context) this.log(sessionId, 'context', this.context);
          return this.context;
        }),
        lastContext: call('sessions.lastContext', ({sessionId}) => {
          this.session(sessionId);
          const last = this.events.findLast(
            e => e.sessionId === sessionId && e.type === 'context',
          );
          return last
            ? {report: last.data as ContextReport, at: last.createdAt}
            : null;
        }),
        answerPermission: call(
          'sessions.answerPermission',
          ({sessionId, toolCallId, decision}) => {
            const answer = this.permissions.get(`${sessionId}:${toolCallId}`);
            if (!answer) {
              throw new Error(
                `The session isn't waiting for an answer about "${toolCallId}".`,
              );
            }
            answer(decision);
          },
        ),
        watchEvents: ({sessionId, after}, emit) => {
          this.calls.push({
            path: 'sessions.watchEvents',
            input: {sessionId, after},
          });
          this.session(sessionId);
          const {status, queued} = this.statusOf(sessionId);
          emit({type: 'status', status, queued});
          for (const event of this.events) {
            if (event.sessionId === sessionId && event.seq > (after ?? 0)) {
              emit({type: 'event', event});
            }
          }
          // As the real one, then the text streaming in so far.
          const draft = this.drafts.get(sessionId);
          if (draft) emit({type: 'text', chunk: draft});
          const watchers = this.sessionWatchers.get(sessionId) ?? new Set();
          this.sessionWatchers.set(sessionId, watchers);
          watchers.add(emit);
          return () => watchers.delete(emit);
        },
      },
      tasks: {
        listTasks: call('tasks.listTasks', ({projectId}) => {
          this.project(projectId);
          return this.tasks
            .filter(t => t.projectId === projectId)
            .sort((a, b) => a.number - b.number)
            .map(t => this.stateOf(t));
        }),
        getTask: call('tasks.getTask', ({id}) => {
          const task = this.tasks.find(t => t.id === id);
          return task ? this.stateOf(task) : null;
        }),
        listLinks: call('tasks.listLinks', ({id}) => {
          this.task(id);
          const linked = (taskId: string) =>
            this.tasks
              .filter(t => t.id === taskId)
              .map(t => {
                const {key, title, status, columnId} = this.stateOf(t);
                return {id: taskId, key, title, status, columnId};
              });
          return {
            needs: (this.needs.get(id) ?? []).flatMap(linked),
            waitedBy: this.tasks
              .filter(t => this.needs.get(t.id)?.includes(id))
              .flatMap(t => linked(t.id)),
            related: (this.related.get(id) ?? []).flatMap(({id: other, why}) =>
              linked(other).map(task => ({...task, why})),
            ),
          };
        }),
        createTask: call('tasks.createTask', ({projectId, ...input}) => {
          const title = input.title.trim();
          if (title === '') throw new Error('A task needs a title.');
          const project = this.project(projectId);
          // As the real one: the branch it starts from is checked before the
          // task is made, so a refused one leaves nothing.
          const repo = this.repoOf(project.path);
          const from = input.from?.trim() || project.baseBranch;
          if (repo && !repo.branches.includes(from)) {
            throw new Error(
              `There is no branch "${from}" to make the task's worktree from. A new repo has none until its first commit.`,
            );
          }
          const number =
            Math.max(
              0,
              ...this.tasks
                .filter(t => t.projectId === projectId)
                .map(t => t.number),
            ) + 1;
          const task: TaskRecord = {
            id: this.id('task'),
            projectId,
            number,
            title,
            overview: input.overview?.trim() ?? '',
            scope: scopeOf(input.scope ?? []),
            leftOut: input.leftOut?.trim() ?? '',
            type: input.type,
            cancelledAt: null,
            worktreePath: `W:\\worktrees\\${project.key}\\${project.key}-${number}`,
            archivedAt: null,
            cleaning: null,
            fromBranch: input.from?.trim() || project.baseBranch,
            columnId: this.firstColumn(projectId),
            lastAgentId: null,
            sendCounts: {},
            heldSends: [],
            envId: null,
            envBy: null,
            filePicks: [],
            ...this.stamps(),
          };
          this.pick(task, input);
          if (task.envId === null) task.envBy = null;
          this.tasks.push(task);
          if (input.needs) this.needs.set(task.id, input.needs);
          this.boardChanged(task.id);
          return this.stateOf(task);
        }),
        updateTask: call('tasks.updateTask', ({id, needs, scope, ...edit}) => {
          const task = this.task(id);
          for (const other of needs ?? []) {
            if (this.needs.get(other)?.includes(id)) {
              throw new Error(
                `${this.stateOf(this.task(other)).key} waits for this task already, so this one can't wait for it.`,
              );
            }
          }
          if (needs) this.needs.set(id, needs);
          if (edit.title !== undefined) {
            if (edit.title.trim() === '')
              throw new Error('A task needs a title.');
            edit.title = edit.title.trim();
          }
          if (scope) task.scope = scopeOf(scope, task.scope);
          Object.assign(task, edit, {updatedAt: new Date()});
          this.boardChanged(id);
        }),
        setFiles: call('tasks.setFiles', ({id, ...picks}) => {
          this.pick(this.task(id), picks);
          this.boardChanged(id);
        }),
        cancelTask: call('tasks.cancelTask', ({id}) => {
          const task = this.task(id);
          if (closedReason(task) !== null) return;
          this.stopWork(id);
          task.cancelledAt = new Date();
          this.boardChanged(id);
        }),
        restoreTask: call('tasks.restoreTask', ({id}) => {
          const task = this.task(id);
          if (task.cancelledAt === null) return;
          task.cancelledAt = null;
          task.columnId = this.firstColumn(task.projectId);
          this.boardChanged(id);
        }),
        archiveTask: call('tasks.archiveTask', ({id}) =>
          this.clean(id, 'archive'),
        ),
        deleteTask: call('tasks.deleteTask', ({id}) =>
          this.clean(id, 'delete'),
        ),
        taskDiff: call('tasks.taskDiff', ({id}) => {
          const task = this.task(id);
          return (
            this.diffs.get(id) ?? {
              patch: '',
              live: true,
              base: {branch: task.fromBranch, commit: FAKE_BASE},
              binaries: [],
              files: [],
            }
          );
        }),
        fileText: call('tasks.fileText', ({blob}) => {
          const text = this.blobs.get(blob);
          if (text === undefined) throw new Error(`There is no blob ${blob}.`);
          return text;
        }),
        listEvents: call('tasks.listEvents', ({id}) => this.eventsOf(id)),
        questions: {
          listQuestions: call('tasks.questions.listQuestions', ({taskId}) =>
            this.byTask(this.questions, taskId),
          ),
          askQuestion: call(
            'tasks.questions.askQuestion',
            ({taskId, ...input}) => this.newQuestion(taskId, input),
          ),
          listChatQuestions: call(
            'tasks.questions.listChatQuestions',
            ({sessionId}) =>
              this.questions
                .filter(q => q.sessionId === sessionId)
                .filter(q => q.answeredAt === null || isNews(q))
                .map(q => {
                  const task = this.task(q.taskId);
                  const {key} = this.project(task.projectId);
                  return {...q, taskKey: `${key}-${task.number}`};
                }),
          ),
          skipQuestion: call(
            'tasks.questions.skipQuestion',
            ({taskId, number}) => {
              const question = this.numbered(
                this.questions,
                taskId,
                number,
                'question Q',
              );
              if (question.answeredAt !== null) return;
              question.skippedAt = new Date();
              this.boardChanged(taskId);
              this.tellTogether(question.sessionId);
            },
          ),
          answerQuestion: call(
            'tasks.questions.answerQuestion',
            ({taskId, number, answer, together}) => {
              const question = this.numbered(
                this.questions,
                taskId,
                number,
                'question Q',
              );
              const options = answer.options ?? [];
              const text = answer.text?.trim() || null;
              if (options.length === 0 && text === null) {
                throw new Error(
                  'An answer needs at least one of the options, or its own words.',
                );
              }
              for (const option of options) {
                if (option >= question.options.length) {
                  throw new Error(`Q${number} has no option ${option + 1}.`);
                }
              }
              if (!question.multiple && options.length > 1) {
                throw new Error(`Q${number} takes one option, not several.`);
              }
              Object.assign(question, {
                chosenOptions: options,
                customAnswer: text,
                answeredAt: new Date(),
                skippedAt: null,
                updatedAt: new Date(),
              });
              // As the real one: the session that asked hears the answer at
              // once, or a chat hears all of its own together.
              if (question.sessionId !== null) {
                this.log(question.sessionId, 'question_answered', {
                  taskId,
                  number,
                  answer: saidOf(question),
                });
                if (together) this.tellTogether(question.sessionId);
                else this.tell(question.sessionId, [question]);
              }
              this.boardChanged(taskId);
              return question;
            },
          ),
          removeQuestion: call(
            'tasks.questions.removeQuestion',
            ({taskId, number}) => {
              this.remove(
                this.questions,
                this.numbered(this.questions, taskId, number, 'question Q'),
              );
              this.boardChanged(taskId);
            },
          ),
        },
        codeComments: {
          listComments: call('tasks.codeComments.listComments', ({taskId}) =>
            this.byTask(this.codeComments, taskId),
          ),
          addComment: call(
            'tasks.codeComments.addComment',
            ({taskId, text, ...comment}) => {
              this.task(taskId);
              if (text.trim() === '')
                throw new Error('A comment needs something to say.');
              const added: CodeComment = {
                id: this.id('comment'),
                taskId,
                number: this.nextNumber(this.codeComments, taskId),
                ...comment,
                text: text.trim(),
                askedAt: null,
                doneAt: null,
                outcome: null,
                ...this.stamps(),
              };
              this.codeComments.push(added);
              this.boardChanged(taskId);
              return added;
            },
          ),
          editComment: call(
            'tasks.codeComments.editComment',
            ({taskId, number, text}) => {
              Object.assign(this.codeComment(taskId, number), {
                text: text.trim(),
                askedAt: null,
                doneAt: null,
                outcome: null,
              });
              this.boardChanged(taskId);
            },
          ),
          removeComment: call(
            'tasks.codeComments.removeComment',
            ({taskId, number}) => {
              this.remove(this.codeComments, this.codeComment(taskId, number));
              this.boardChanged(taskId);
            },
          ),
        },
        milestones: {
          listMilestones: call('tasks.milestones.listMilestones', ({taskId}) =>
            this.byTask(this.milestones, taskId),
          ),
          addMilestone: call(
            'tasks.milestones.addMilestone',
            ({taskId, title, description}) => {
              this.task(taskId);
              if (title.trim() === '')
                throw new Error('A milestone needs a title.');
              const milestone: Milestone = {
                id: this.id('milestone'),
                taskId,
                number: this.nextNumber(this.milestones, taskId),
                title: title.trim(),
                description: description ?? '',
                ...this.stamps(),
              };
              this.milestones.push(milestone);
              this.boardChanged(taskId);
              return milestone;
            },
          ),
          updateMilestone: call(
            'tasks.milestones.updateMilestone',
            ({taskId, number, ...edit}) => {
              const milestone = this.numbered(
                this.milestones,
                taskId,
                number,
                'milestone M',
              );
              if (edit.title !== undefined && edit.title.trim() === '') {
                throw new Error('A milestone needs a title.');
              }
              Object.assign(milestone, edit, {updatedAt: new Date()});
              this.boardChanged(taskId);
            },
          ),
          removeMilestone: call(
            'tasks.milestones.removeMilestone',
            ({taskId, number}) => {
              const milestone = this.numbered(
                this.milestones,
                taskId,
                number,
                'milestone M',
              );
              this.remove(this.milestones, milestone);
              for (const item of this.workItems) {
                if (item.milestoneId === milestone.id) item.milestoneId = null;
              }
              this.boardChanged(taskId);
            },
          ),
        },
        goals: {
          listGoals: call('tasks.goals.listGoals', ({taskId}) =>
            this.byTask(this.goals, taskId),
          ),
          addGoal: call(
            'tasks.goals.addGoal',
            ({taskId, text, description}) => {
              this.task(taskId);
              if (text.trim() === '') throw new Error('A goal needs its text.');
              const goal: Goal = {
                id: this.id('goal'),
                taskId,
                number: this.nextNumber(this.goals, taskId),
                text: text.trim(),
                description: description ?? '',
                ...this.stamps(),
              };
              this.goals.push(goal);
              this.boardChanged(taskId);
              return goal;
            },
          ),
          updateGoal: call(
            'tasks.goals.updateGoal',
            ({taskId, number, ...edit}) => {
              const goal = this.numbered(this.goals, taskId, number, 'goal G');
              if (edit.text !== undefined && edit.text.trim() === '') {
                throw new Error('A goal needs its text.');
              }
              Object.assign(goal, edit, {updatedAt: new Date()});
              this.boardChanged(taskId);
            },
          ),
          removeGoal: call('tasks.goals.removeGoal', ({taskId, number}) => {
            const goal = this.numbered(this.goals, taskId, number, 'goal G');
            this.remove(this.goals, goal);
            for (const item of this.workItems) {
              item.goalIds = item.goalIds.filter(g => g !== goal.id);
            }
            this.boardChanged(taskId);
          }),
        },
        workItems: {
          listWorkItems: call('tasks.workItems.listWorkItems', ({taskId}) =>
            this.byTask(this.workItems, taskId),
          ),
          addWorkItem: call(
            'tasks.workItems.addWorkItem',
            ({taskId, ...input}) => {
              this.task(taskId);
              if (input.title.trim() === '')
                throw new Error('A work item needs a title.');
              const item: WorkItem = {
                id: this.id('item'),
                taskId,
                number: this.nextNumber(this.workItems, taskId),
                title: input.title.trim(),
                description: input.description ?? '',
                status: 'todo',
                request: null,
                milestoneId: this.milestoneId(taskId, input.milestone),
                goalIds: this.goalIds(taskId, input.goals),
                labelIds: input.labelIds ?? [],
                outcome: null,
                ...this.stamps(),
              };
              this.workItems.push(item);
              this.boardChanged(taskId);
              return item;
            },
          ),
          updateWorkItem: call(
            'tasks.workItems.updateWorkItem',
            ({taskId, number, ...edit}) => {
              const item = this.workItem(taskId, number);
              if (edit.title !== undefined) {
                if (edit.title.trim() === '')
                  throw new Error('A work item needs a title.');
                item.title = edit.title.trim();
              }
              if (edit.description !== undefined)
                item.description = edit.description;
              if (edit.milestone !== undefined) {
                item.milestoneId = this.milestoneId(taskId, edit.milestone);
              }
              if (edit.goals !== undefined)
                item.goalIds = this.goalIds(taskId, edit.goals);
              if (edit.labelIds !== undefined) item.labelIds = edit.labelIds;
              item.updatedAt = new Date();
              this.boardChanged(taskId);
            },
          ),
          removeWorkItem: call(
            'tasks.workItems.removeWorkItem',
            ({taskId, number}) => {
              const item = this.workItem(taskId, number);
              if (item.status === 'active') {
                throw new Error(
                  `W${number} is being done now. Move the task out of its column first, which stops it.`,
                );
              }
              this.remove(this.workItems, item);
              this.boardChanged(taskId);
            },
          ),
        },
        testCases: {
          listTestCases: call(
            'tasks.testCases.listTestCases',
            ({taskId, number}) => {
              const item = this.workItem(taskId, number);
              return this.testCases
                .filter(t => t.workItemId === item.id)
                .sort((a, b) => a.number - b.number);
            },
          ),
          addTestCase: call(
            'tasks.testCases.addTestCase',
            ({taskId, number, text, expected}) => {
              const item = this.workItem(taskId, number);
              if (text.trim() === '') {
                throw new Error('A test case needs to say what it tests.');
              }
              const testCase: TestCase = {
                id: this.id('test'),
                workItemId: item.id,
                number:
                  Math.max(
                    0,
                    ...this.testCases
                      .filter(t => t.workItemId === item.id)
                      .map(t => t.number),
                  ) + 1,
                text: text.trim(),
                expected: expected ?? '',
                status: 'untested',
                note: null,
                ...this.stamps(),
              };
              this.testCases.push(testCase);
              this.boardChanged(taskId);
              return testCase;
            },
          ),
          updateTestCase: call(
            'tasks.testCases.updateTestCase',
            ({taskId, number, testCase, ...edit}) => {
              const found = this.testCase(taskId, number, testCase);
              Object.assign(found, edit, {updatedAt: new Date()});
              this.boardChanged(taskId);
            },
          ),
          removeTestCase: call(
            'tasks.testCases.removeTestCase',
            ({taskId, number, testCase}) => {
              this.remove(
                this.testCases,
                this.testCase(taskId, number, testCase),
              );
              this.boardChanged(taskId);
            },
          ),
        },
        board: {
          getBoard: call('tasks.board.getBoard', ({projectId}) => {
            this.project(projectId);
            return this.boardOf(projectId);
          }),
          listTasks: call('tasks.board.listTasks', ({projectId}) =>
            this.boardTasks(projectId),
          ),
          watchBoard: ({projectId}, emit) => {
            this.calls.push({
              path: 'tasks.board.watchBoard',
              input: {projectId},
            });
            emit(structuredClone(this.boardTasks(projectId)));
            const watchers = this.boardWatchers.get(projectId) ?? new Set();
            this.boardWatchers.set(projectId, watchers);
            watchers.add(emit);
            return () => watchers.delete(emit);
          },
          moveTask: call('tasks.board.moveTask', ({taskId, to}) => {
            const task = this.task(taskId);
            const columns = this.boardOf(task.projectId)?.columns ?? [];
            const wanted = to.trim().toLowerCase();
            const column = columns.find(
              c => c.id === to || c.name.toLowerCase() === wanted,
            );
            if (!column) {
              throw new Error(
                `The board has no column "${to.trim()}". Its columns are: ${columns.map(c => c.name).join(', ')}.`,
              );
            }
            task.sendCounts = {};
            return this.move(task, column, 'person');
          }),
          moveChecks: call('tasks.board.moveChecks', ({taskId}) => {
            const task = this.task(taskId);
            const out: Record<string, string | null> = {};
            for (const column of this.boardOf(task.projectId)?.columns ?? []) {
              out[column.id] =
                column.id === task.columnId
                  ? null
                  : this.refusalOf(task, column);
            }
            return out;
          }),
          commentOnTask: call(
            'tasks.board.commentOnTask',
            ({taskId, text, images = [], files = []}) => {
              const said = text.trim();
              if (said === '' && images.length === 0 && files.length === 0) {
                throw new Error('A comment needs something to say.');
              }
              this.task(taskId).sendCounts = {};
              this.taskSays(taskId, 'comment', {
                text: said,
                ...(images.length > 0 && {images}),
                ...(files.length > 0 && {files: this.sentFilesAt(files)}),
              });
            },
          ),
          answererOf: call('tasks.board.answererOf', ({taskId}) => {
            const task = this.task(taskId);
            const board = this.boardOf(task.projectId);
            if (!board || closedReason(task) !== null) return null;
            const named = (id: string | null) =>
              board.agents.find(a => a.id === id);
            // One working now, else the last one told something, else the first.
            const busy = this.sessions
              .filter(
                s =>
                  s.taskId === taskId && this.statusOf(s.id).status !== 'idle',
              )
              .flatMap(s => named(s.agentId) ?? []);
            const last = named(task.lastAgentId);
            const answers =
              last && (busy.length === 0 || busy.includes(last))
                ? last
                : (busy[0] ?? board.agents[0]);
            return answers?.name ?? null;
          }),
          requestChanges: call(
            'tasks.board.requestChanges',
            ({taskId, items = [], text = '', comments = []}) => {
              const task = this.task(taskId);
              const closed = closedReason(task);
              if (closed !== null) {
                throw new Error(
                  `${this.stateOf(task).key} can't be changed. ${closed}`,
                );
              }
              const whole = text.trim();
              if (
                items.some(i => i.text.trim() === '') ||
                (items.length === 0 && whole === '')
              ) {
                throw new Error('Say what to change.');
              }
              const asked = items.map(i => ({
                item: this.workItem(taskId, i.number),
                text: i.text.trim(),
              }));
              for (const {item, text: change} of asked) {
                item.request = item.request
                  ? `${item.request}\n\n${change}`
                  : change;
                if (item.status === 'done') item.status = 'todo';
              }
              const {told, last} = this.askedOf(task, asked, whole);
              // Kept as a work item only while no agent can be told it.
              if (whole !== '' && last === null) {
                this.addItem(taskId, titleFrom(whole), whole);
              }
              this.taskSays(taskId, 'changes_requested', {
                by: 'person',
                items: asked.map(({item, text: change}) => ({
                  number: item.number,
                  text: change,
                })),
                ...(whole !== '' && {text: whole}),
              });
              for (const number of comments) {
                this.codeComment(taskId, number).askedAt = new Date();
              }
              task.sendCounts = {};
              for (const [name, text] of told) {
                this.workflowSent(taskId, null, text, {
                  agentName: name,
                  event: 'comment_added',
                });
              }
              return {told: [...told.keys()]};
            },
          ),
          stopAgent: call('tasks.board.stopAgent', ({taskId, agentId}) => {
            const session = this.sessions.find(
              s =>
                s.taskId === taskId &&
                s.agentId === agentId &&
                s.clearedAt === null,
            );
            if (!session || this.statusOf(session.id).status === 'idle') {
              return;
            }
            const told = this.events.findLast(
              e => e.sessionId === session.id && e.type === 'prompt',
            )?.data as {text?: string} | undefined;
            this.stop(session.id);
            for (const item of this.byTask(this.workItems, taskId)) {
              if (item.status === 'active') item.status = 'todo';
            }
            this.holdBack(taskId, {
              nodeId: null,
              agentId,
              text: told?.text ?? '',
              event: 'task_moved',
              why: 'stopped',
            });
            const agent = this.agents.find(a => a.id === agentId)?.name;
            this.taskSays(taskId, 'work_stopped', {
              agent,
              why: 'stopped',
              message: `${agent} was stopped.`,
            });
          }),
          continueAgent: call(
            'tasks.board.continueAgent',
            ({taskId, agentId}) => {
              const task = this.task(taskId);
              const held = task.heldSends.find(h => h.agentId === agentId);
              const closed = closedReason(task);
              if (closed !== null) return closed;
              if (held === undefined) return null;
              const agent = this.agents.find(a => a.id === held.agentId);
              if (!agent) {
                return 'The workflow no longer has the agent it was for. Move the task instead.';
              }
              task.heldSends = task.heldSends.filter(h => h !== held);
              task.sendCounts = held.nodeId === null ? {} : {[held.nodeId]: 1};
              this.taskSays(taskId, 'kept_going', {agent: agent.name});
              this.workflowSent(taskId, held.nodeId, held.text, {
                agentName: agent.name,
                ...(held.event !== undefined && {event: held.event}),
              });
              return null;
            },
          ),
          wouldLose: call('tasks.board.wouldLose', ({taskId}) => ({
            uncommitted: [],
            commitsOnNoBranch: [],
            ...this.leftovers.get(taskId),
            working: this.cardOf(this.task(taskId))
              .agents.filter(a => a.running)
              .map(a => a.name),
          })),
          useWorkflow: call(
            'tasks.board.useWorkflow',
            ({projectId, workflowId}) =>
              this.useWorkflow(projectId, workflowId),
          ),
        },
      },
      workflows: {
        listWorkflows: call('workflows.listWorkflows', () =>
          this.workflows.map(w => ({
            ...w,
            usedBy: this.projects.filter(p => p.workflowId === w.id).length,
          })),
        ),
        duplicateWorkflow: call('workflows.duplicateWorkflow', ({id, name}) => {
          const {workflow} = this.workflowOf(id);
          if (name !== undefined && name.trim() === '') {
            throw new Error('A workflow needs a name.');
          }
          return this.copyWorkflow(id, name?.trim() ?? `${workflow.name} copy`)
            .workflow;
        }),
        getWorkflow: call('workflows.getWorkflow', ({id}) =>
          this.workflowOf(id),
        ),
        problems: call('workflows.problems', ({id}) =>
          this.problemsOf(this.workflowOf(id)),
        ),
        wiring: call('workflows.wiring', ({id}) => ({
          refused: this.refusedIn(this.workflowOf(id)),
          onlyIsIn: this.onlyIsIn,
        })),
        nodeTypes: call('workflows.nodeTypes', () => NODE_TYPES),
        watchChanges: (_input, emit) => {
          this.calls.push({path: 'workflows.watchChanges', input: undefined});
          this.workflowWatchers.add(emit);
          return () => this.workflowWatchers.delete(emit);
        },
        createWorkflow: call('workflows.createWorkflow', ({name}) => {
          if (name.trim() === '') throw new Error('A workflow needs a name.');
          const workflow = {
            id: this.id('workflow'),
            name: name.trim(),
            ...this.stamps(),
          };
          this.workflows.push(workflow);
          // As the real one: a To do and a Done column, and nothing else yet.
          for (const [position, column] of [
            {name: 'To do', category: 'unstarted', color: 'gray'} as const,
            {name: 'Done', category: 'done', color: 'green'} as const,
          ].entries()) {
            this.columns.push({
              id: this.id('column'),
              workflowId: workflow.id,
              position: position + 1,
              ...column,
              ...this.stamps(),
            });
          }
          return workflow;
        }),
        renameWorkflow: call('workflows.renameWorkflow', ({id, name}) => {
          if (name.trim() === '') throw new Error('A workflow needs a name.');
          this.workflowOf(id).workflow.name = name.trim();
        }),
        removeWorkflow: call('workflows.removeWorkflow', ({id}) => {
          this.workflowOf(id);
          if (this.workflows.length === 1) {
            throw new Error("The last workflow can't be removed.");
          }
          const usedBy = this.projects.filter(p => p.workflowId === id).length;
          if (usedBy > 0) {
            throw new Error(
              `${usedBy} project${usedBy === 1 ? ' runs' : 's run'} on this workflow. Put ${usedBy === 1 ? 'it' : 'them'} on another one first.`,
            );
          }
          this.dropWorkflow(id);
        }),
        columns: {
          addColumn: call(
            'workflows.columns.addColumn',
            ({workflowId, ...input}) => {
              const {columns} = this.workflowOf(workflowId);
              if (input.name.trim() === '')
                throw new Error('A column needs a name.');
              const column: Column = {
                id: this.id('column'),
                workflowId,
                position: Math.max(0, ...columns.map(c => c.position)) + 1,
                category: input.category ?? 'started',
                color: input.color ?? ('gray' as ColumnColor),
                name: input.name.trim(),
                ...this.stamps(),
              };
              this.takeOver(workflowId, column.category);
              this.columns.push(column);
              return column;
            },
          ),
          updateColumn: call(
            'workflows.columns.updateColumn',
            ({id, ...edit}) => {
              const column = this.columns.find(c => c.id === id);
              if (!column)
                throw new Error(`The workflow has no column "${id}".`);
              if (edit.name !== undefined && edit.name.trim() === '') {
                throw new Error('A column needs a name.');
              }
              if (
                edit.category !== undefined &&
                edit.category !== column.category
              ) {
                if (column.category !== 'started') {
                  throw new Error(ONLY_COLUMN[column.category]);
                }
                this.takeOver(column.workflowId, edit.category);
              }
              Object.assign(
                column,
                edit,
                edit.name !== undefined && {name: edit.name.trim()},
                {updatedAt: new Date()},
              );
            },
          ),
          moveColumn: call('workflows.columns.moveColumn', ({id, to}) => {
            const column = this.columns.find(c => c.id === id);
            if (!column) throw new Error(`The workflow has no column "${id}".`);
            const order = this.columns
              .filter(c => c.workflowId === column.workflowId && c.id !== id)
              .sort((a, b) => a.position - b.position);
            const at = Math.min(Math.max(to, 1), order.length + 1) - 1;
            order.splice(at, 0, column);
            order.forEach((c, index) => {
              c.position = index + 1;
            });
            column.updatedAt = new Date();
          }),
          removeColumn: call('workflows.columns.removeColumn', ({id}) => {
            const column = this.columns.find(c => c.id === id);
            if (!column) throw new Error(`The workflow has no column "${id}".`);
            if (column.category !== 'started') {
              throw new Error(ONLY_COLUMN[column.category]);
            }
            if (this.tasks.some(t => t.columnId === id)) {
              throw new Error(
                'Tasks are in that column. Move them out before removing it.',
              );
            }
            this.remove(this.columns, column);
            for (const wire of this.wires.filter(w => w.fromPort === id)) {
              this.remove(this.wires, wire);
            }
          }),
        },
        agents: {
          addAgent: call(
            'workflows.agents.addAgent',
            ({workflowId, ...input}) => {
              const {agents} = this.workflowOf(workflowId);
              if (input.name.trim() === '')
                throw new Error('An agent needs a name.');
              const agent: WorkflowAgent = {
                id: this.id('agent'),
                workflowId,
                position: Math.max(0, ...agents.map(a => a.position)) + 1,
                name: input.name.trim(),
                agent: input.agent ?? 'claude-code',
                mode:
                  input.mode === undefined
                    ? 'auto'
                    : input.mode?.trim() || null,
                model: input.model?.trim() || null,
                effort: input.effort?.trim() || null,
                instructions:
                  input.instructions?.trim() ??
                  '{tukod}\n\n{project}\n\n{rules}\n\n{task}',
                autoCompact: input.autoCompact ?? null,
                ...this.stamps(),
              };
              this.agents.push(agent);
              return agent;
            },
          ),
          updateAgent: call('workflows.agents.updateAgent', ({id, ...edit}) => {
            const agent = this.agents.find(a => a.id === id);
            if (!agent) throw new Error(`The workflow has no agent "${id}".`);
            if (edit.name !== undefined && edit.name.trim() === '') {
              throw new Error('An agent needs a name.');
            }
            Object.assign(
              agent,
              edit,
              edit.name !== undefined && {name: edit.name.trim()},
              edit.mode !== undefined && {mode: edit.mode?.trim() || null},
              edit.model !== undefined && {model: edit.model?.trim() || null},
              edit.effort !== undefined && {
                effort: edit.effort?.trim() || null,
              },
              edit.instructions !== undefined && {
                instructions: edit.instructions.trim(),
              },
              {updatedAt: new Date()},
            );
          }),
          removeAgent: call('workflows.agents.removeAgent', ({id}) => {
            const agent = this.agents.find(a => a.id === id);
            if (!agent) throw new Error(`The workflow has no agent "${id}".`);
            this.remove(this.agents, agent);
          }),
        },
        nodes: {
          addNode: call('workflows.nodes.addNode', ({workflowId, ...input}) => {
            this.workflowOf(workflowId);
            const info = NODE_TYPES.find(t => t.type === input.type);
            if (!info) throw new Error(`There is no node "${input.type}".`);
            const node: WorkflowNode = {
              id: this.id('node'),
              workflowId,
              kind: info.kind,
              type: info.type,
              config: {
                ...info.defaults,
                // One that tells an agent something starts with the first.
                ...(info.kind === 'action' &&
                  'agentId' in info.defaults && {
                    agentId: this.workflowOf(workflowId).agents[0]?.id ?? null,
                  }),
                // A new Which column? has every one ticked.
                ...(info.type === 'column_is' && {
                  columnIds: this.workflowOf(workflowId).columns.map(c => c.id),
                }),
                ...input.config,
              },
              x: input.x,
              y: input.y,
              ...this.stamps(),
            };
            this.nodes.push(node);
            return node;
          }),
          updateNode: call('workflows.nodes.updateNode', ({id, ...edit}) => {
            const node = this.nodes.find(n => n.id === id);
            if (!node) throw new Error(`The workflow has no node "${id}".`);
            if (edit.x !== undefined) node.x = edit.x;
            if (edit.y !== undefined) node.y = edit.y;
            if (edit.config !== undefined) {
              node.config = {...node.config, ...edit.config};
              // A choice no longer ticked takes its wires along.
              const ports = portsOf(node);
              for (const wire of this.wires.filter(
                w => w.fromNodeId === id && !ports.includes(w.fromPort),
              )) {
                this.remove(this.wires, wire);
              }
            }
            node.updatedAt = new Date();
          }),
          removeNode: call('workflows.nodes.removeNode', ({id}) => {
            const node = this.nodes.find(n => n.id === id);
            if (!node) throw new Error(`The workflow has no node "${id}".`);
            this.remove(this.nodes, node);
            for (const wire of this.wires.filter(
              w => w.fromNodeId === id || w.toNodeId === id,
            )) {
              this.remove(this.wires, wire);
            }
          }),
        },
        wires: {
          addWire: call('workflows.wires.addWire', ({workflowId, ...input}) => {
            const {nodes, wires} = this.workflowOf(workflowId);
            const from = nodes.find(n => n.id === input.fromNodeId);
            if (!from)
              throw new Error(
                `The workflow has no node "${input.fromNodeId}".`,
              );
            const to = nodes.find(n => n.id === input.toNodeId);
            if (!to)
              throw new Error(`The workflow has no node "${input.toNodeId}".`);
            if (from.id === to.id) {
              throw new Error("A node can't be wired to itself.");
            }
            const info = NODE_TYPES.find(t => t.type === from.type);
            if (!portsOf(from).includes(input.fromPort)) {
              throw new Error(
                `${info?.label ?? from.type} has no way out called "${input.fromPort}".`,
              );
            }
            const refused = this.refusedIn(this.workflowOf(workflowId)).find(
              r => r.fromNodeId === from.id && r.toNodeId === to.id,
            );
            if (refused) throw new Error(refused.message);
            const same = wires.find(
              w =>
                w.fromNodeId === from.id &&
                w.fromPort === input.fromPort &&
                w.toNodeId === to.id,
            );
            if (same) return same;
            const wire: Wire = {
              id: this.id('wire'),
              workflowId,
              ...input,
              ...this.stamps(),
            };
            this.wires.push(wire);
            return wire;
          }),
          removeWire: call('workflows.wires.removeWire', ({id}) => {
            const wire = this.wires.find(w => w.id === id);
            if (!wire) throw new Error(`The workflow has no wire "${id}".`);
            this.remove(this.wires, wire);
          }),
        },
      },
    };
  }

  // Projects.

  private repoOf(folder: string) {
    return this.repos.find(
      r =>
        folder === r.root ||
        folder.startsWith(`${r.root}\\`) ||
        folder.startsWith(`${r.root}/`),
    );
  }

  private inspect(folder: string): {root: string; branches: string[]} {
    const repo = this.repoOf(folder);
    if (!repo) throw new Error(`${folder} is not in a git repo.`);
    return {root: repo.root, branches: [...repo.branches]};
  }

  private newProject(input: {
    folder: string;
    baseBranch: string;
    name?: string | undefined;
    key?: string | undefined;
    folders?: string[] | undefined;
  }): Project {
    if (this.projects.some(p => p.path === input.folder)) {
      throw new Error(`${input.folder} is already a project.`);
    }
    const name = (input.name ?? baseName(input.folder)).trim();
    if (name === '') throw new Error('A project needs a name.');
    let key = input.key?.trim();
    if (key !== undefined && this.projects.some(p => p.key === key)) {
      throw new Error(`Another project already has the key "${key}".`);
    }
    for (let n = 1; key === undefined; n += 1) {
      const candidate = n === 1 ? keyFrom(name) : `${keyFrom(name)}${n}`;
      if (!this.projects.some(p => p.key === candidate)) key = candidate;
    }
    return this.addProject({
      name,
      key,
      path: input.folder,
      baseBranch: input.baseBranch,
      folders: input.folders ?? [],
    });
  }

  private project(id: string): Project {
    const project = this.projects.find(p => p.id === id);
    if (!project) throw new Error(`There is no project "${id}".`);
    return project;
  }

  private env(id: string): Env & {files: EnvFile[]} {
    const env = this.envs.find(e => e.id === id);
    if (!env) throw new Error(`There is no env "${id}".`);
    return env;
  }

  /** What is in an env: the project's own files for `null`. */
  private envFiles(projectId: string, id: string | null): EnvFile[] {
    this.project(projectId);
    return id === null
      ? (this.ownEnv.get(projectId) ?? [])
      : this.env(id).files;
  }

  private file(id: string) {
    const file = this.files.find(f => f.id === id);
    if (!file)
      throw new Error(`"${id}" isn't one of the project's files here.`);
    return file;
  }

  /** The file as it is listed. */
  private projectFile(id: string): ProjectFile {
    const file = this.file(id);
    return {
      ...file,
      inProject: this.disk.has(this.ownPath(id)),
      versions: byName(this.versions.filter(v => v.fileId === id)).map(sized),
    };
  }

  /** Where the project has its own of the file. */
  private ownPath(fileId: string): string {
    const {projectId, path} = this.file(fileId);
    return `${this.project(projectId).path}\\${path.replaceAll('/', '\\')}`;
  }

  private onDisk(path: string): string {
    const content = this.disk.get(path);
    if (content === undefined) throw new Error(`There is no file at ${path}.`);
    return content;
  }

  private version(id: string) {
    const version = this.versions.find(v => v.id === id);
    if (!version) throw new Error(`There is no version "${id}".`);
    return version;
  }

  private versionContent(fileId: string, id: string | null): string {
    return id === null
      ? this.onDisk(this.ownPath(fileId))
      : this.version(id).content;
  }

  private refuseVersionInUse({id, name}: {id: string; name: string}): void {
    this.refuseInUse(name, t => t.filePicks.some(p => p.versionId === id));
  }

  /** As the real one: what a task that isn't archived has is kept. */
  private refuseInUse(name: string, has: (task: TaskRecord) => boolean): void {
    const keys = this.tasks
      .filter(t => t.archivedAt === null && has(t))
      .map(t => this.stateOf(t).key);
    if (keys.length === 0) return;
    throw new Error(
      `${keys.join(', ')} ${keys.length === 1 ? 'has' : 'have'} ${name}. Pick another there first.`,
    );
  }

  /** Gives the task what the person picked; what isn't given stays. */
  private pick(
    task: TaskRecord,
    {
      envId,
      files = [],
    }: {
      envId?: string | null | undefined;
      files?: Array<{fileId: string; versionId: string | null}> | undefined;
    },
  ): void {
    const by = {kind: 'person'} as const;
    if (envId !== undefined && envId !== task.envId) {
      if (envId !== null) this.env(envId);
      Object.assign(task, {envId, envBy: by});
    }
    for (const {fileId, versionId} of files) {
      this.file(fileId);
      task.filePicks = task.filePicks.filter(p => p.fileId !== fileId);
      if (versionId === null) continue;
      this.version(versionId);
      task.filePicks.push({fileId, versionId, by});
    }
  }

  private label(id: string): Label {
    const label = this.labels.find(t => t.id === id);
    if (!label) throw new Error(`There is no label "${id}".`);
    return label;
  }

  private labelName(projectId: string, name: string, self?: string): string {
    const trimmed = name.trim();
    if (trimmed === '') throw new Error('A label needs a name.');
    if (
      this.labels.some(
        t => t.projectId === projectId && t.name === trimmed && t.id !== self,
      )
    ) {
      throw new Error(`The project already has a label "${trimmed}".`);
    }
    return trimmed;
  }

  // Tasks.

  private task(id: string): TaskRecord {
    const task = this.tasks.find(t => t.id === id);
    if (!task) throw new Error(`There is no task "${id}".`);
    return task;
  }

  private stateOf(task: TaskRecord): Task {
    const project = this.project(task.projectId);
    return {
      ...task,
      key: `${project.key}-${task.number}`,
      status: statusOf(task, this.boardOf(task.projectId)?.columns ?? []),
    };
  }

  private byTask<T extends {taskId: string; number: number}>(
    all: T[],
    taskId: string,
  ): T[] {
    this.task(taskId);
    return all
      .filter(x => x.taskId === taskId)
      .sort((a, b) => a.number - b.number);
  }

  private nextNumber(
    all: Array<{taskId: string; number: number}>,
    taskId: string,
  ) {
    return (
      Math.max(0, ...all.filter(x => x.taskId === taskId).map(x => x.number)) +
      1
    );
  }

  private numbered<T extends {taskId: string; number: number}>(
    all: T[],
    taskId: string,
    number: number,
    what: string,
  ): T {
    this.task(taskId);
    const found = all.find(x => x.taskId === taskId && x.number === number);
    if (!found) throw new Error(`The task has no ${what}${number}.`);
    return found;
  }

  private codeComment(taskId: string, number: number): CodeComment {
    return this.numbered(this.codeComments, taskId, number, 'comment C');
  }

  /** An agent says it is through with a comment. */
  finishComment(taskId: string, number: number, outcome: string): void {
    Object.assign(this.codeComment(taskId, number), {
      doneAt: new Date(),
      outcome,
    });
    this.boardChanged(taskId);
  }

  private workItem(taskId: string, number: number): WorkItem {
    return this.numbered(this.workItems, taskId, number, 'work item W');
  }

  private testCase(taskId: string, number: number, testCase: number): TestCase {
    const item = this.workItem(taskId, number);
    const found = this.testCases.find(
      t => t.workItemId === item.id && t.number === testCase,
    );
    if (!found) throw new Error(`The work item has no test case T${testCase}.`);
    return found;
  }

  private milestoneId(taskId: string, number: number | null | undefined) {
    if (number === null || number === undefined) return null;
    return this.numbered(this.milestones, taskId, number, 'milestone M').id;
  }

  private goalIds(taskId: string, numbers: number[] | undefined): string[] {
    return (numbers ?? []).map(
      n => this.numbered(this.goals, taskId, n, 'goal G').id,
    );
  }

  private remove<T>(all: T[], item: T): void {
    all.splice(all.indexOf(item), 1);
  }

  // Workflows and boards.

  private workflowOf(id: string): Workflow {
    const workflow = this.workflows.find(w => w.id === id);
    if (!workflow) throw new Error(`There is no workflow "${id}".`);
    return {
      workflow,
      columns: this.columns
        .filter(c => c.workflowId === id)
        .sort((a, b) => a.position - b.position),
      agents: this.agents
        .filter(a => a.workflowId === id)
        .sort((a, b) => a.position - b.position),
      nodes: this.nodes.filter(n => n.workflowId === id),
      wires: this.wires.filter(w => w.workflowId === id),
    };
  }

  /** The workflow the project runs on, whole. */
  private boardOf(projectId: string): Workflow | null {
    const {workflowId} = this.project(projectId);
    return workflowId === null ? null : this.workflowOf(workflowId);
  }

  /** Where new tasks go: the first column that isn't started, or the first. */
  private firstColumn(projectId: string): string | null {
    const columns = this.boardOf(projectId)?.columns ?? [];
    const first = columns.find(c => c.category === 'unstarted') ?? columns[0];
    return first?.id ?? null;
  }

  private dropWorkflow(id: string): void {
    const {workflow, columns, agents, nodes, wires} = this.workflowOf(id);
    this.remove(this.workflows, workflow);
    for (const c of columns) this.remove(this.columns, c);
    for (const a of agents) this.remove(this.agents, a);
    for (const n of nodes) this.remove(this.nodes, n);
    for (const w of wires) this.remove(this.wires, w);
  }

  /** A copy of a workflow whole, its parts pointing at the copied ones. */
  private copyWorkflow(fromId: string, name: string): Workflow {
    const from = this.workflowOf(fromId);
    const workflow = {id: this.id('workflow'), name, ...this.stamps()};
    this.workflows.push(workflow);
    const ids = new Map<string, string>();
    for (const agent of from.agents) {
      const id = this.id('agent');
      ids.set(agent.id, id);
      this.agents.push({
        ...agent,
        id,
        workflowId: workflow.id,
        ...this.stamps(),
      });
    }
    for (const column of from.columns) {
      const id = this.id('column');
      ids.set(column.id, id);
      this.columns.push({
        ...column,
        id,
        workflowId: workflow.id,
        ...this.stamps(),
      });
    }
    for (const node of from.nodes) {
      const id = this.id('node');
      ids.set(node.id, id);
      const config = pointedAt(node.config, ids);
      this.nodes.push({
        ...node,
        id,
        workflowId: workflow.id,
        config,
        ...this.stamps(),
      });
    }
    for (const wire of from.wires) {
      this.wires.push({
        ...wire,
        id: this.id('wire'),
        workflowId: workflow.id,
        fromNodeId: ids.get(wire.fromNodeId)!,
        fromPort: ids.get(wire.fromPort) ?? wire.fromPort,
        toNodeId: ids.get(wire.toNodeId)!,
        ...this.stamps(),
      });
    }
    return this.workflowOf(workflow.id);
  }

  /** The wires a workflow can't have: into an event, or one a test said. */
  private refusedIn({nodes}: Workflow): RefusedWire[] {
    return [
      ...nodes
        .filter(n => n.kind === 'event')
        .flatMap(event =>
          nodes
            .filter(n => n.id !== event.id)
            .map(from => ({
              fromNodeId: from.id,
              toNodeId: event.id,
              message: 'Nothing is wired into an event: it starts a chain.',
            })),
        ),
      ...this.refusedWires,
    ];
  }

  /** What is wrong with a workflow, as the real check finds it, errors first. */
  private problemsOf({agents, nodes, wires}: Workflow): WorkflowProblem[] {
    const problems: WorkflowProblem[] = [];
    const next = (id: string) =>
      wires.filter(w => w.fromNodeId === id).map(w => w.toNodeId);
    const reached = new Set<string>();
    const queue = nodes
      .filter(n => n.kind === 'event' && n.type !== 'before_task_moved')
      .flatMap(n => next(n.id));
    while (queue.length > 0) {
      const id = queue.shift()!;
      if (reached.has(id)) continue;
      reached.add(id);
      queue.push(...next(id));
    }
    if (
      ![...reached].some(id => nodes.find(n => n.id === id)?.type === 'send')
    ) {
      problems.push({
        level: 'error',
        message: 'No agent is ever told anything, so nothing happens to tasks.',
        fix: 'Wire an event, like On task moved, through to a Send.',
      });
    }
    for (const node of nodes) {
      const has = (id: unknown) => agents.some(a => a.id === id);
      const {agentId, agentIds} = node.config;
      if (
        (['send', 'clear_session'].includes(node.type) && !has(agentId)) ||
        (node.type === 'agent_is' &&
          !(Array.isArray(agentIds) && agentIds.some(has)))
      ) {
        problems.push({
          level: 'error',
          message: `${NODE_TYPES.find(t => t.type === node.type)?.label ?? node.type} has no agent.`,
          fix: 'Pick one of the agents.',
          nodeId: node.id,
        });
      }
      if (node.kind !== 'event' && !wires.some(w => w.toNodeId === node.id)) {
        problems.push({
          level: 'warning',
          message: `${NODE_TYPES.find(t => t.type === node.type)?.label ?? node.type} isn't wired to anything before it, so it never runs.`,
          fix: 'Wire it after an event, or remove it.',
          nodeId: node.id,
        });
      }
    }
    return problems.sort((a, b) =>
      a.level === b.level ? 0 : a.level === 'error' ? -1 : 1,
    );
  }

  /** The project's tasks as its board shows them, by number. */
  private boardTasks(projectId: string): BoardTask[] {
    this.project(projectId);
    return this.tasks
      .filter(t => t.projectId === projectId)
      .sort((a, b) => a.number - b.number)
      .map(task => this.cardOf(task));
  }

  private cardOf(task: TaskRecord): BoardTask {
    const items = this.byTask(this.workItems, task.id);
    const cases = this.testCases.filter(t =>
      items.some(i => i.id === t.workItemId),
    );
    // A cleared session is no longer its agent's.
    const sessions = this.sessions
      .filter(
        s => s.taskId === task.id && s.agentId !== null && s.clearedAt === null,
      )
      .map(s => this.chatOf(s));
    const open = closedReason(task) === null;
    return {
      ...this.stateOf(task),
      workItems: items.map(({number, title, status}) => ({
        number,
        title,
        status,
      })),
      tests: {
        passed: cases.filter(t => t.status === 'passed').length,
        total: cases.length,
      },
      sessions,
      attention: open ? this.attentionOf(task, sessions) : null,
      state: open ? this.doing(task, sessions) : 'idle',
      agents: this.agentsOf(task, sessions),
      needs: [...(this.needs.get(task.id) ?? [])],
    };
  }

  /** What the task is doing: waiting on the person first, then working, then paused. */
  private doing(task: TaskRecord, sessions: Chat[]): BoardTask['state'] {
    const asks = this.byTask(this.questions, task.id).some(
      q => q.answeredAt === null && q.sessionId !== null,
    );
    if (
      asks ||
      sessions.some(s => s.status === 'waiting') ||
      task.heldSends.some(h => h.why === 'waits')
    ) {
      return 'waiting';
    }
    if (sessions.some(s => s.status !== 'idle' || s.queued.length > 0)) {
      return 'working';
    }
    return task.heldSends.length > 0 ? 'paused' : 'idle';
  }

  /** What each named agent with a session on the task is doing, as the real board says it. */
  private agentsOf(task: TaskRecord, sessions: Chat[]): BoardTask['agents'] {
    const open = this.byTask(this.questions, task.id).filter(
      q => q.answeredAt === null,
    );
    return (this.boardOf(task.projectId)?.agents ?? []).flatMap(
      ({id, name, agent}): BoardTask['agents'] => {
        const session = sessions.findLast(s => s.agentId === id);
        const held = task.heldSends.find(h => h.agentId === id);
        if (!session && !held) return [];
        const since = (type: string) =>
          this.events.findLast(
            e => e.sessionId === session?.id && e.type === type,
          )?.createdAt ?? null;
        const row = {
          id,
          name,
          agent,
          sessionId: session?.id ?? null,
          running: false,
          message: null,
          question: null,
          canContinue: false,
        };
        if (session?.status === 'waiting') {
          return [{...row, why: 'permission', at: since('permission_asked')}];
        }
        if (
          session &&
          (session.status !== 'idle' || session.queued.length > 0)
        ) {
          return [{...row, running: true, why: null, at: since('prompt')}];
        }
        const asked = session && open.find(q => q.sessionId === session.id);
        if (asked || held?.why === 'waits') {
          const question = asked ?? open[0];
          return [
            {
              ...row,
              why: 'question',
              question: question?.number ?? null,
              at: question?.createdAt ?? null,
            },
          ];
        }
        if (held) {
          return [
            {
              ...row,
              why: held.why as Exclude<HeldSend['why'], 'waits'>,
              message: held.message ?? null,
              at: new Date(held.at),
              canContinue: closedReason(task) === null,
            },
          ];
        }
        return [{...row, why: 'finished', at: since('stop')}];
      },
    );
  }

  /** What about a task waits on the person, as the real board reads it. */
  private attentionOf(task: TaskRecord, sessions: Chat[]): Attention | null {
    const questions = this.byTask(this.questions, task.id).filter(
      q => q.answeredAt === null,
    );
    const [question] = questions;
    if (question) {
      return {
        kind: 'question',
        message:
          questions.length === 1
            ? question.text
            : `${questions.length} questions wait for your answer.`,
        at: question.createdAt,
      };
    }
    const asking = sessions.find(s => s.status === 'waiting');
    if (asking) {
      return {
        kind: 'permission',
        message: 'An agent asks for permission.',
        at:
          this.events.findLast(
            e => e.sessionId === asking.id && e.type === 'permission_asked',
          )?.createdAt ?? asking.updatedAt,
      };
    }
    if (sessions.some(s => s.status !== 'idle' || s.queued.length > 0)) {
      return null;
    }
    const held = task.heldSends.find(h => h.why !== 'waits');
    if (held) {
      const agent =
        this.agents.find(a => a.id === held.agentId)?.name ?? 'An agent';
      return {
        kind: 'stopped',
        message: stoppedText(agent, held),
        at: new Date(held.at),
      };
    }
    const story = this.sessions.find(s => s.taskId === task.id && s.story);
    const last = this.events.findLast(
      e => e.sessionId === story?.id && STORY_STATES.includes(e.type),
    );
    if (!last) return null;
    const at = last.createdAt;
    const {message, to, told} = (last.data ?? {}) as Record<string, unknown>;
    // An agent that was told why sees to it itself.
    if (told === true) return null;
    const said = typeof message === 'string' ? message : '';
    switch (last.type) {
      case 'move_refused':
        return {
          kind: 'refused',
          message: `Not moved to ${String(to)}. ${said}`,
          at,
        };
      default:
        return null;
    }
  }

  /** The task's story: where the board logs what happens to it. */
  private storyOf(task: TaskRecord): string {
    const story = this.sessions.find(s => s.taskId === task.id && s.story);
    if (story) return story.id;
    const session: SessionRecord = {
      id: this.id('session'),
      projectId: task.projectId,
      taskId: task.id,
      story: true,
      agentId: null,
      agent: 'claude-code',
      agentSessionId: null,
      clearedAt: null,
      ...UNSET,
      ...this.stamps(),
    };
    this.sessions.push(session);
    return session.id;
  }

  /** Everything logged for a task, each with who it's from. */
  private eventsOf(taskId: string): TaskEvent[] {
    this.task(taskId);
    return this.events.flatMap(e => {
      const session = this.sessions.find(s => s.id === e.sessionId);
      if (session?.taskId !== taskId) return [];
      const agent = this.agents.find(a => a.id === session.agentId);
      return [{...e, author: agent?.name ?? 'tukod'}];
    });
  }

  /** The column its work items are done in, as the default workflow: the first started one. */
  private workColumn(projectId: string): Column | undefined {
    return this.boardOf(projectId)?.columns.find(c => c.category === 'started');
  }

  /**
   * What the workflow says to a task with work left moving to the column:
   * as the default's, a check of the column before a Block the move.
   */
  private blockOf(task: TaskRecord, to: Column): string | null {
    const board = this.boardOf(task.projectId);
    const block = board?.nodes.find(n => n.type === 'refuse');
    const guarded = board?.nodes.some(
      n =>
        n.type === 'column_is' &&
        Array.isArray(n.config.columnIds) &&
        n.config.columnIds.includes(to.id) &&
        board.wires.some(
          w =>
            w.toNodeId === n.id &&
            board.nodes.find(e => e.id === w.fromNodeId)?.type ===
              'before_task_moved',
        ),
    );
    if (!block || !guarded) return null;
    const items = this.byTask(this.workItems, task.id);
    const left = items.filter(i => i.status !== 'done');
    if (items.length > 0 && left.length === 0) return null;
    return String(block.config.reason).replaceAll(
      '{left}',
      items.length === 0
        ? 'its work items (it has none yet)'
        : left.map(i => `W${i.number} ${i.title}`).join(', '),
    );
  }

  /** Why the task can't go to the column: closed, a test's refusal, or work left. */
  private refusalOf(task: TaskRecord, to: Column): string | null {
    return (
      closedReason(task) ?? this.refusals.get(to.id) ?? this.blockOf(task, to)
    );
  }

  /** There is one column for new tasks and one done one: another becoming it takes it over. */
  private takeOver(workflowId: string, category: Column['category']): void {
    if (category === 'started') return;
    for (const column of this.columns) {
      if (column.workflowId === workflowId && column.category === category) {
        column.category = 'started';
      }
    }
  }

  /**
   * Moves the task to the column unless it is refused, as the real board
   * does: the move or refusal goes in its story, one in the column where
   * work is done has Build told to do its work items, and one moved
   * back to a column that isn't started has its agents stopped. Its agents'
   * turns aren't run.
   */
  private move(
    task: TaskRecord,
    to: Column,
    by: 'person' | 'workflow' | 'agent',
  ): MoveOutcome {
    if (task.columnId === to.id) {
      return {moved: false, columnId: task.columnId, refusal: null};
    }
    const from = this.columns.find(c => c.id === task.columnId);
    const how = {from: from?.name ?? null, to: to.name, by};
    const refusal = this.refusalOf(task, to);
    if (refusal !== null) {
      this.taskSays(task.id, 'move_refused', {
        ...how,
        message: refusal,
      });
      return {moved: false, columnId: task.columnId, refusal};
    }
    const items = this.byTask(this.workItems, task.id);
    if (
      to.category === 'unstarted' ||
      (by === 'person' && items.some(i => i.status === 'active'))
    ) {
      this.stopWork(task.id);
    }
    if (by !== 'workflow') task.heldSends = [];
    task.columnId = to.id;
    task.updatedAt = new Date();
    this.taskSays(task.id, 'moved', {
      ...how,
      colors: {from: from?.color ?? null, to: to.color},
    });
    if (to.id === this.workColumn(task.projectId)?.id) this.workOn(task);
    return {moved: true, columnId: to.id, refusal: null};
  }

  /** Has the task's work gone on with: where it is, or by moving it there. One not started stays. */
  private startWork(task: TaskRecord): MoveOutcome {
    const stay = {moved: false, columnId: task.columnId, refusal: null};
    const now = this.columns.find(c => c.id === task.columnId);
    if (now?.category === 'unstarted') return stay;
    const column = this.workColumn(task.projectId);
    if (!column) {
      return {
        ...stay,
        refusal: 'No column of the workflow has an agent told to do its work.',
      };
    }
    if (column.id !== task.columnId) return this.move(task, column, 'person');
    const busy = this.sessions.some(
      s => s.taskId === task.id && this.statusOf(s.id).status !== 'idle',
    );
    if (!busy) {
      task.heldSends = [];
      this.workOn(task);
    }
    return stay;
  }

  /** Has Build told to do the task's work items, as the default workflow's Send. */
  private workOn(task: TaskRecord): void {
    const send = this.boardOf(task.projectId)?.nodes.find(
      n => n.type === 'send',
    );
    if (!send) return;
    this.workflowSent(
      task.id,
      send.id,
      String(send.config.text).replaceAll('{task.key}', this.stateOf(task).key),
    );
  }

  /**
   * Who is told of what the person wants changed, and what, as the real one:
   * each work item's own agent, and the last one for the task as a whole.
   * Nobody until the work has started.
   */
  private askedOf(
    task: TaskRecord,
    asked: Array<{item: WorkItem; text: string}>,
    whole: string,
  ): {told: Map<string, string>; last: string | null} {
    const told = new Map<string, string>();
    const column = this.columns.find(c => c.id === task.columnId);
    const nameOf = (id: string | null) =>
      this.agents.find(a => a.id === id)?.name ?? null;
    const last =
      column?.category === 'unstarted' ? null : nameOf(task.lastAgentId);
    const tell = (name: string | null, text: string) => {
      if (name === null || column?.category === 'unstarted') return;
      const before = told.get(name);
      told.set(name, before === undefined ? text : `${before}\n\n${text}`);
    };
    for (const {item, text} of asked) {
      tell(
        this.doerOf(item) ?? last,
        `W${item.number}, ${item.title}:\n${text}`,
      );
    }
    if (whole !== '') tell(last, whole);
    return {told, last};
  }

  /** The agent that last turned the work item on. */
  private doerOf(item: WorkItem): string | null {
    const started = this.eventsOf(item.taskId).findLast(
      e => e.type === 'item_started' && e.workItemId === item.id,
    );
    return (started?.data as {agent?: string} | undefined)?.agent ?? null;
  }

  /** Stops the task's agents, and puts the work item being done back to do. */
  private stopWork(taskId: string): void {
    const task = this.task(taskId);
    for (const session of this.sessions.filter(s => s.taskId === taskId)) {
      this.stop(session.id);
    }
    for (const item of this.byTask(this.workItems, taskId)) {
      if (item.status === 'active') item.status = 'todo';
    }
    task.heldSends = [];
  }

  /** Adds a work item at the end of the task's. */
  private addItem(taskId: string, title: string, description: string): void {
    this.workItems.push({
      id: this.id('item'),
      taskId,
      number: this.nextNumber(this.workItems, taskId),
      title,
      description,
      status: 'todo',
      request: null,
      milestoneId: null,
      goalIds: [],
      labelIds: [],
      outcome: null,
      ...this.stamps(),
    });
  }

  /**
   * Runs the project on another workflow, its tasks going to the column of
   * the same name and kind, or else the first of the kind. Refused while its
   * agents work, as the real one.
   */
  private useWorkflow(projectId: string, workflowId: string): void {
    const project = this.project(projectId);
    if (project.workflowId === workflowId) return;
    const {columns} = this.workflowOf(workflowId);
    const cards = this.boardTasks(projectId);
    const busy = cards.filter(
      t =>
        t.sessions.some(s => s.status !== 'idle') ||
        t.workItems.some(i => i.status === 'active'),
    );
    if (busy.length > 0) {
      throw new Error(
        `The project can't change its workflow while agents work on ${busy.map(t => t.key).join(', ')}. Stop them first.`,
      );
    }
    project.workflowId = workflowId;
    for (const task of this.tasks.filter(t => t.projectId === projectId)) {
      const was = this.columns.find(c => c.id === task.columnId);
      const category = was?.category ?? 'unstarted';
      const to =
        columns.find(c => c.name === was?.name && c.category === category) ??
        columns.find(c => c.category === category) ??
        columns[0];
      Object.assign(task, {
        columnId: to?.id ?? null,
        lastAgentId: null,
        heldSends: [],
        sendCounts: {},
      });
    }
    this.projectChanged(projectId);
  }

  private boardChanged(taskId: string): void {
    const task = this.tasks.find(t => t.id === taskId);
    if (task) this.projectChanged(task.projectId);
  }

  /** The project's board's watchers hear its tasks as they are now. */
  private projectChanged(projectId: string): void {
    const watchers = this.boardWatchers.get(projectId);
    if (!watchers || watchers.size === 0) return;
    const tasks = this.boardTasks(projectId);
    for (const emit of watchers) emit(structuredClone(tasks));
  }

  // Sessions.

  /** The settings as they apply now: each as saved, or its default. */
  private appSettings(): AppSettings {
    return {
      theme: this.settings.theme ?? 'dark',
      textSize: this.settings.textSize ?? 'normal',
      codeFont: this.settings.codeFont ?? {
        family: 'Iosevka',
        size: 14,
        weight: 'medium',
      },
      diffFont: this.settings.diffFont,
      reduceMotion: this.settings.reduceMotion,
      worktreeRoot: this.settings.worktreeRoot ?? this.defaultWorktreeRoot,
      defaultWorktreeRoot: this.defaultWorktreeRoot,
    };
  }

  private codingAgent(id: string): CodingAgent {
    const agent = this.codingAgents.find(a => a.id === id);
    if (!agent) throw new Error(`tukod knows no coding agent "${id}".`);
    return agent;
  }

  private session(id: string): SessionRecord {
    const session = this.sessions.find(s => s.id === id);
    if (!session) throw new Error(`There is no session "${id}".`);
    return session;
  }

  private statusOf(sessionId: string) {
    return this.status.get(sessionId) ?? {status: 'idle' as const, queued: []};
  }

  /**
   * As the real one: a session that starts running goes after the others,
   * keeps its place while it runs, and leaves when it goes idle. Watchers
   * hear the list after each change.
   */
  private runningChanged(sessionId: string, status: SessionStatus): void {
    if (status === 'idle') this.running.delete(sessionId);
    else this.running.set(sessionId, status);
    if (this.runningWatchers.size === 0) return;
    const now = this.runningNow();
    for (const emit of this.runningWatchers) emit(structuredClone(now));
  }

  /** Every running session, newest first. One deleted since is left out. */
  private runningNow(): RunningSession[] {
    return [...this.running].reverse().flatMap(([sessionId, status]) => {
      const session = this.sessions.find(s => s.id === sessionId);
      const project =
        this.projects.find(p => p.id === session?.projectId) ?? null;
      // One whose project is gone is gone with it.
      if (!session || (session.projectId !== null && !project)) return [];
      const task = this.tasks.find(t => t.id === session.taskId);
      const agent = this.agents.find(a => a.id === session.agentId);
      // The work item being done is the one its agent works on.
      const item = this.workItems.find(
        i => i.taskId === session.taskId && i.status === 'active',
      );
      return [
        {
          sessionId,
          status,
          project: project && {
            id: project.id,
            key: project.key,
            name: project.name,
          },
          task:
            task && project
              ? {id: task.id, key: `${project.key}-${task.number}`}
              : null,
          agent: agent?.name ?? null,
          workItem: item?.number ?? null,
        },
      ];
    });
  }

  /** As the real one: named by the first line of its first message. */
  private chatOf(session: SessionRecord): Chat {
    const first = this.events.find(
      e => e.sessionId === session.id && e.type === 'prompt',
    );
    const text = (first?.data as {text?: unknown} | undefined)?.text;
    const title =
      typeof text === 'string'
        ? (text
            .split('\n')
            .map(line => line.trim())
            .find(line => line !== '') ?? null)
        : null;
    return {...session, ...this.statusOf(session.id), title};
  }

  /** The project's chats, or with `null` those with no project. */
  private chatsOf(projectId: string | null): Chat[] {
    if (projectId !== null) this.project(projectId);
    return this.sessions
      .filter(s => s.projectId === projectId && s.taskId === null)
      .map(s => this.chatOf(s));
  }

  private newChat(projectId: string | null, agent = 'claude-code'): Chat {
    if (projectId !== null) this.project(projectId);
    const session: SessionRecord = {
      id: this.id('session'),
      projectId,
      taskId: null,
      story: false,
      agentId: null,
      agent,
      agentSessionId: null,
      clearedAt: null,
      ...UNSET,
      ...this.stamps(),
    };
    this.sessions.push(session);
    return this.chatOf(session);
  }

  private queueTurn(sessionId: string, turn: Turn): void {
    const turns = this.turns.get(sessionId) ?? [];
    turns.push(turn);
    this.turns.set(sessionId, turns);
  }

  /** Saves an event to the session's log and tells its watchers. */
  private log(
    sessionId: string,
    type: string,
    data: unknown,
    workItemId: string | null = null,
  ): SessionEvent {
    const event = {
      id: this.id('event'),
      sessionId,
      seq: this.events.filter(e => e.sessionId === sessionId).length + 1,
      createdAt: new Date(),
      type,
      data,
      workItemId,
    } as SessionEvent;
    this.events.push(event);
    // A turn refused for want of a login signs its coding agent out.
    if (
      type === 'failed' &&
      (data as {reason?: unknown} | null)?.reason === 'login_required'
    ) {
      const agentId = this.sessions.find(s => s.id === sessionId)?.agent;
      const agent = this.codingAgents.find(a => a.id === agentId);
      if (agent) {
        Object.assign(agent, {
          status: 'login',
          problem: 'Log in from tukod to use it.',
        });
      }
    }
    // These end the text streamed so far, as the real log's do.
    if (['message', 'thought', 'stop', 'failed'].includes(type)) {
      this.drafts.delete(sessionId);
    }
    this.emitSession(sessionId, {type: 'event', event});
    return event;
  }

  private emitSession(sessionId: string, update: SessionUpdate): void {
    for (const emit of this.sessionWatchers.get(sessionId) ?? []) emit(update);
  }

  private runStep(sessionId: string, step: AgentStep): Promise<void> | void {
    switch (step.type) {
      case 'text': {
        const old = this.drafts.get(sessionId);
        this.drafts.set(sessionId, {
          kind: step.kind,
          text: old?.kind === step.kind ? old.text + step.text : step.text,
          messageId: null,
        });
        this.emitSession(sessionId, {
          type: 'text',
          chunk: {kind: step.kind, text: step.text, messageId: null},
        });
        return;
      }
      case 'message':
      case 'thought':
        this.log(sessionId, step.type, {text: step.text, messageId: null});
        return;
      case 'event':
        this.log(sessionId, step.event, step.data);
        return;
      case 'permission': {
        this.log(sessionId, 'permission_asked', {
          toolCallId: step.toolCallId,
          toolCall: {id: step.toolCallId, title: step.title},
        });
        this.setStatus(sessionId, 'waiting');
        return new Promise(resolve => {
          this.permissions.set(`${sessionId}:${step.toolCallId}`, decision => {
            this.permissions.delete(`${sessionId}:${step.toolCallId}`);
            this.log(sessionId, 'permission', {
              toolCallId: step.toolCallId,
              decision,
              request: {},
            });
            this.setStatus(sessionId, 'working');
            resolve();
          });
        });
      }
    }
  }

  private newQuestion(
    taskId: string,
    input: AskedQuestion,
    asker: Pick<Question, 'sessionId' | 'workItemId'> = {
      sessionId: null,
      workItemId: null,
    },
  ): Question {
    this.task(taskId);
    if (input.text.trim() === '') throw new Error('A question needs its text.');
    const options = (input.options ?? []).map(o => ({
      label: o.label,
      description: o.description ?? null,
    }));
    if (options.some(o => o.label.trim() === '')) {
      throw new Error('Every option needs a label.');
    }
    const question: Question = {
      id: this.id('question'),
      taskId,
      number: this.nextNumber(this.questions, taskId),
      text: input.text.trim(),
      options,
      multiple: input.multiple ?? false,
      chosenOptions: [],
      customAnswer: null,
      answeredAt: null,
      skippedAt: null,
      toldAnswer: null,
      ...asker,
      ...this.stamps(),
    };
    this.questions.push(question);
    this.boardChanged(taskId);
    return question;
  }

  /** A session's agent asks a question on the task, as with ask_question. */
  agentAsks(
    sessionId: string,
    taskId: string,
    input: AskedQuestion,
    workItemId: string | null = null,
  ): Question {
    const question = this.newQuestion(taskId, input, {sessionId, workItemId});
    const {number, text, options, multiple} = question;
    this.log(sessionId, 'question_asked', {
      taskId,
      number,
      text,
      options,
      multiple,
    });
    return question;
  }

  /** Tells a chat its answers once none of its questions waits, then lets go what waited for that. */
  private tellTogether(sessionId: string | null): void {
    this.tellNews(sessionId);
    if (sessionId !== null && this.statusOf(sessionId).status === 'idle') {
      this.next(sessionId);
    }
  }

  private tellNews(sessionId: string | null): void {
    const asked = this.questions.filter(
      q => q.sessionId !== null && q.sessionId === sessionId,
    );
    if (asked.some(q => q.answeredAt === null && q.skippedAt === null)) return;
    const news = asked.filter(isNews);
    if (sessionId !== null && news.length > 0) this.tell(sessionId, news);
  }

  private tell(sessionId: string, questions: readonly Question[]): void {
    const answers = questions.map(q => ({
      taskId: q.taskId,
      number: q.number,
      question: q.text,
      answer: q.answeredAt === null ? null : saidOf(q),
      ...(q.toldAnswer && {was: q.toldAnswer}),
    }));
    for (const q of questions) {
      q.toldAnswer = q.answeredAt === null ? '' : saidOf(q);
    }
    void this.send({
      sessionId,
      text: answers
        .map(a => `The person answered Q${a.number}: ${a.answer}`)
        .join('\n'),
      answers,
    });
  }

  /** The sent files at these paths. As the real one, one that isn't there is refused. */
  private sentFilesAt(paths: string[]): SentFile[] {
    return paths.map(path => {
      const file = this.sentFiles.find(f => f.path === path);
      if (!file) throw new Error(`There is no file at ${path} anymore.`);
      return file;
    });
  }

  /** As the real one: on a turn, it waits for that to end, or stops it and goes next. */
  private async send(input: SentMessage): Promise<'end_turn' | 'cancelled'> {
    const {sessionId, text, images = [], files = [], id, answers} = input;
    const session = this.session(sessionId);
    // Its first message starts the agent's conversation.
    session.agentSessionId ??= `agent-${sessionId}`;
    const {status} = this.statusOf(sessionId);
    if (status === 'idle') return this.turn(input);
    return new Promise(settle => {
      const message = {
        id: id ?? this.id('message'),
        text,
        images,
        ...(files.length > 0 && {files: this.sentFilesAt(files)}),
        at: new Date(),
        ...(answers !== undefined && {answers}),
      };
      const waiting = this.waiting.get(sessionId) ?? [];
      const now = input.whenBusy === 'interrupt';
      const free = now || answers !== undefined;
      this.waiting.set(
        sessionId,
        now
          ? [{message, input, free, settle}, ...waiting]
          : [...waiting, {message, input, free, settle}],
      );
      if (now) this.endTurn(sessionId);
      else this.setStatus(sessionId, status);
    });
  }

  /** One turn on a message, then the next that waits. */
  private async turn(input: SentMessage): Promise<'end_turn' | 'cancelled'> {
    const {sessionId, text, view, images = [], files = [], id, answers} = input;
    const at = (this.turnsBegun.get(sessionId) ?? 0) + 1;
    this.turnsBegun.set(sessionId, at);
    const over = () =>
      this.turnsBegun.get(sessionId) !== at ||
      this.statusOf(sessionId).status === 'idle';
    // As the real one, the agent hears where the person is only when it changed.
    const told = this.toldViews.get(sessionId);
    const tell = view !== undefined && view !== told;
    if (tell) this.toldViews.set(sessionId, view);
    this.setStatus(sessionId, 'working');
    this.log(sessionId, 'prompt', {
      text,
      ...(tell && {context: `The person is looking at ${view}.`}),
      ...(images.length > 0 && {images}),
      ...(files.length > 0 && {files: this.sentFilesAt(files)}),
      ...(id !== undefined && {id}),
      ...(answers !== undefined && {answers}),
    });
    const turn = this.turns.get(sessionId)?.shift() ?? {steps: [], held: false};
    for (const step of turn.steps) {
      await this.runStep(sessionId, step);
      if (over()) return 'cancelled';
    }
    if (turn.held) {
      await new Promise<void>(resolve => this.releases.set(sessionId, resolve));
    }
    if (over()) return 'cancelled';
    this.releases.delete(sessionId);
    this.log(sessionId, 'stop', {stopReason: 'end_turn'});
    this.next(sessionId);
    return 'end_turn';
  }

  /** Goes on with the first message nothing holds, or with nothing. */
  private next(sessionId: string): void {
    const waiting = this.waiting.get(sessionId) ?? [];
    // As the real one: sent before the chat asked, it waits for the answers.
    const held = ({free, message}: WaitingMessage) =>
      !free &&
      this.questions.some(
        q =>
          q.sessionId === sessionId &&
          q.answeredAt === null &&
          q.skippedAt === null &&
          q.createdAt >= message.at,
      );
    const first = waiting.find(w => !held(w));
    this.waiting.set(
      sessionId,
      waiting
        .filter(w => w !== first)
        .map(w =>
          held(w) ? {...w, message: {...w.message, held: true as const}} : w,
        ),
    );
    if (first) void this.turn(first.input).then(first.settle);
    else this.setStatus(sessionId, 'idle');
  }

  /** Takes a message that waits out of the queue, if it still does. */
  private takeWaiting(
    sessionId: string,
    messageId: string,
  ): WaitingMessage | undefined {
    const waiting = this.waiting.get(sessionId) ?? [];
    const found = waiting.find(w => w.message.id === messageId);
    this.waiting.set(
      sessionId,
      waiting.filter(w => w !== found),
    );
    return found;
  }

  /** Stops the turn; what waits goes next. */
  private endTurn(sessionId: string): void {
    this.log(sessionId, 'cancel', {});
    this.log(sessionId, 'stop', {stopReason: 'cancelled'});
    const held = this.releases.get(sessionId);
    this.releases.delete(sessionId);
    this.next(sessionId);
    held?.();
  }

  private stop(sessionId: string): void {
    if (this.statusOf(sessionId).status === 'idle') return;
    for (const {settle} of this.waiting.get(sessionId) ?? []) {
      settle('cancelled');
    }
    this.waiting.delete(sessionId);
    this.endTurn(sessionId);
  }

  // Ids and times.

  private id(kind: string): string {
    this.ids += 1;
    return `${kind}-${this.ids}`;
  }

  private stamps(): {createdAt: Date; updatedAt: Date} {
    const now = new Date();
    return {createdAt: now, updatedAt: now};
  }
}
