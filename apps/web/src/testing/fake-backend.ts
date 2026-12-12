// The desktop app's API, kept in memory, for the screens' tests. Each
// procedure keeps the contract the real one does: the same results, the same
// order, and the same refusals with the same words. Agents are replaced by
// saved answers: a test says what the agent does on its next turn.
import type {
  BoardWorkItem,
  ContextReport,
  Chat,
  Column,
  ColumnColor,
  Fact,
  Goal,
  Milestone,
  Project,
  Question,
  RunningSession,
  SessionEvent,
  SessionStatus,
  SessionUpdate,
  Tag,
  Task,
  TaskStatus,
  TestCase,
  TextChunk,
  ApproveResult,
  FolderDiff,
  NodePort,
  NodeTypeInfo,
  Wire,
  Workflow,
  WorkflowAgent,
  WorkflowNode,
  WorkflowProblem,
  WorkItem,
  WorkItemEvent,
  CodingAgent,
  SendPreview,
  AppSettings,
  About,
} from '@/lib/api';
import type {ApiImplementation, Emit} from './fake-link';

type TaskRecord = Omit<Task, 'key' | 'status'>;

/** The commit every fake task and work item starts at. */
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

/** A session's own settings while it leaves every one to Settings. */
const UNSET = {mode: null, model: null, effort: null, autoCompact: null};

/**
 * The events a work item's failure is read from, as the real board reads
 * them: the latest refusal, stuck turn or stopped loop, unless a move or a
 * prompt came after it. The board's watchers hear of each.
 */
const FAILURE_EVENTS = [
  'move_refused',
  'turn_stuck',
  'loop_stopped',
  'moved',
  'prompt',
];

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

/** The workflow tukod saves first, as the real one seeds it: To do, In progress, Done. */
export const DEFAULT_COLUMNS: Array<
  Pick<Column, 'name' | 'category' | 'color'>
> = [
  {name: 'To do', category: 'unstarted', color: 'gray'},
  {name: 'In progress', category: 'started', color: 'amber'},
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
    scope: 'item',
    instructions:
      "You build work items: make the change, run its tests in the combined folder, and fix what fails until they pass. Follow the project's rules.",
    autoCompact: null,
  },
];

/**
 * Its graph, as the real default's: config names columns by their index in
 * DEFAULT_COLUMNS (`col:1`) and agents by theirs (`agent:0`), made ids when
 * seeded.
 */
export const DEFAULT_NODES: Array<
  Pick<WorkflowNode, 'kind' | 'type' | 'config' | 'x' | 'y'> & {ref: string}
> = [
  {
    ref: 'start',
    kind: 'event',
    type: 'start',
    config: {columnId: 'col:0'},
    x: 0,
    y: 0,
  },
  {
    ref: 'start-move',
    kind: 'action',
    type: 'move',
    config: {
      columnId: 'col:1',
      target: 'this',
      fromColumnId: null,
      number: null,
    },
    x: 260,
    y: 0,
  },
  {ref: 'moved', kind: 'event', type: 'item_moved', config: {}, x: 0, y: 140},
  {
    ref: 'into-doing',
    kind: 'condition',
    type: 'column_is',
    config: {columnId: 'col:1', which: 'to'},
    x: 260,
    y: 140,
  },
  {
    ref: 'do-it',
    kind: 'action',
    type: 'send',
    config: {
      agentId: 'agent:0',
      text: '{project}\n\n{rules}\n\n{task}\n\n{item}\n\nDo W{item.number}, "{item.title}": make the change in your folder, send it to the combined folder, run the tests there and fix what fails until they pass, and mark each of its test cases with set_test_result. End your turn once it is done.',
    },
    x: 520,
    y: 140,
  },
  {
    ref: 'finished',
    kind: 'event',
    type: 'session_finished',
    config: {agentId: null},
    x: 0,
    y: 280,
  },
  {
    ref: 'in-doing',
    kind: 'condition',
    type: 'column_is',
    config: {columnId: 'col:1', which: 'in'},
    x: 260,
    y: 280,
  },
  {
    ref: 'to-done',
    kind: 'action',
    type: 'move',
    config: {
      columnId: 'col:2',
      target: 'this',
      fromColumnId: null,
      number: null,
    },
    x: 520,
    y: 280,
  },
  {
    ref: 'moved-done',
    kind: 'event',
    type: 'item_moved',
    config: {},
    x: 0,
    y: 420,
  },
  {
    ref: 'into-done',
    kind: 'condition',
    type: 'column_is',
    config: {columnId: 'col:2', which: 'to'},
    x: 260,
    y: 420,
  },
  {
    ref: 'hand-over',
    kind: 'action',
    type: 'send',
    config: {
      agentId: 'agent:0',
      text: "W{item.number} is done. Hand over its changes the way the project's rules say. If they don't say how, leave them in the combined folder: the person takes them from there.",
    },
    x: 520,
    y: 420,
  },
  {
    ref: 'commented',
    kind: 'event',
    type: 'comment_added',
    config: {},
    x: 0,
    y: 560,
  },
  {
    ref: 'pass-comment',
    kind: 'action',
    type: 'send',
    config: {
      agentId: 'agent:0',
      text: 'The person commented on W{item.number}: {comment}',
    },
    x: 260,
    y: 560,
  },
  {ref: 'end', kind: 'event', type: 'end', config: {}, x: 0, y: 700},
];

export const DEFAULT_WIRES: Array<{from: string; port: NodePort; to: string}> =
  [
    {from: 'start', port: 'out', to: 'start-move'},
    {from: 'moved', port: 'out', to: 'into-doing'},
    {from: 'into-doing', port: 'true', to: 'do-it'},
    {from: 'finished', port: 'out', to: 'in-doing'},
    {from: 'in-doing', port: 'true', to: 'to-done'},
    {from: 'moved-done', port: 'out', to: 'into-done'},
    {from: 'into-done', port: 'true', to: 'hand-over'},
    {from: 'commented', port: 'out', to: 'pass-comment'},
  ];

const event = (
  type: string,
  label: string,
  description: string,
  blanks: string[] = [],
  defaults: Record<string, unknown> = {},
  fixed = false,
): NodeTypeInfo =>
  ({
    type,
    kind: 'event',
    label,
    description,
    ports: ['out'],
    defaults,
    fixed,
    blanks,
  }) as NodeTypeInfo;
const condition = (
  type: string,
  label: string,
  description: string,
  defaults: Record<string, unknown>,
): NodeTypeInfo =>
  ({
    type,
    kind: 'condition',
    label,
    description,
    ports: ['true', 'false'],
    defaults,
    fixed: false,
    blanks: [],
  }) as NodeTypeInfo;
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
    fixed: false,
    blanks: [],
  }) as NodeTypeInfo;

/** Every kind of node, as the real catalog has them, in its order. */
export const NODE_TYPES: NodeTypeInfo[] = [
  event(
    'start',
    'Start',
    'You press Play on a work item in the column it watches, or a chat starts it.',
    [],
    {columnId: null},
    true,
  ),
  event(
    'item_created',
    'On item created',
    'A work item is made, with its task or added later.',
  ),
  event(
    'before_item_moved',
    'Before item moved',
    'A work item is about to move, by a drag or a Move. Its chain may only check conditions and refuse.',
    ['from', 'to', 'by'],
  ),
  event('item_moved', 'On item moved', 'A work item moved to another column.', [
    'from',
    'to',
    'by',
  ]),
  event(
    'session_finished',
    'On session finished',
    "A named agent's turn ended normally, with nothing waiting on the person.",
    ['reply', 'note', 'agent'],
    {agentId: null},
  ),
  event(
    'session_stuck',
    'On session stuck',
    "A named agent's turn ended with an error, a refusal or a limit.",
    ['reason', 'agent'],
    {agentId: null},
  ),
  event(
    'question_asked',
    'On question asked',
    'A named agent asked the person something.',
    ['question', 'agent'],
    {agentId: null},
  ),
  event(
    'comment_added',
    'On comment added',
    'The person commented on a work item.',
    ['comment'],
  ),
  event(
    'start_requested',
    'On start requested',
    "An agent asked for another work item to be started. It's that work item that comes out.",
    ['by'],
  ),
  event(
    'end',
    'End',
    'The person approves the task, before its folders go. No work item comes out.',
    [],
    {},
    true,
  ),
  condition(
    'column_is',
    'Column is',
    'Where the work item is, or is moving from or to.',
    {columnId: null, which: 'in'},
  ),
  condition(
    'moved_by',
    'Moved by',
    'Who moved it: the person, the workflow, or an agent.',
    {by: 'person'},
  ),
  condition('agent_is', 'Agent is', 'Which named agent the event came from.', {
    agentId: null,
  }),
  condition(
    'item_is',
    'Item is',
    'What its agents are doing: working, idle, waiting on the person, or stuck.',
    {state: 'idle'},
  ),
  condition(
    'test_cases_pass',
    'Test cases pass',
    'Its test cases are marked passed: all of them, or at least some.',
    {atLeast: null},
  ),
  condition('has_tag', 'Has tag', 'It is about this tag.', {tag: ''}),
  condition(
    'touches_files',
    'Touches files',
    'Its changes touch files like this, such as src/db/**.',
    {pattern: ''},
  ),
  condition(
    'column_has_room',
    'Column has room',
    'Fewer work items than this are in a column: a cap on how many run at once.',
    {columnId: null, max: 3},
  ),
  action(
    'send',
    'Send',
    'Tells one of the named agents something about the work item.',
    {agentId: null, text: ''},
  ),
  action(
    'move',
    'Move',
    'Moves a work item to a column: this one, the next one waiting in a column, or one by number.',
    {columnId: null, target: 'this', fromColumnId: null, number: null},
  ),
  action(
    'refuse',
    'Refuse',
    'Stops the move about to happen, saying why. Only after Before item moved.',
    {reason: ''},
    [],
  ),
  action(
    'clear_session',
    'Clear session',
    "Ends a named agent's conversation for the work item, or its whole-task one, so the next Send to it starts a new one.",
    {agentId: null},
  ),
];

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

/** A task's status, as the real one works it out. */
function statusOf(
  task: TaskRecord,
  items: WorkItem[],
  columns: Column[],
): TaskStatus {
  if (task.cancelledAt !== null) return 'cancelled';
  if (task.approvedAt !== null) return 'approved';
  if (items.length === 0) return 'planning';
  const category = (item: WorkItem) =>
    columns.find(c => c.id === item.columnId)?.category ?? null;
  if (items.every(item => category(item) === 'done')) return 'done';
  if (items.some(item => ['started', 'done'].includes(category(item) ?? '')))
    return 'in_progress';
  return 'planning';
}

export class FakeBackend {
  private ids = 0;
  /** What `pickFolder` answers next, in order. `null` is a cancel. */
  readonly picks: Array<string | null> = [];
  /** Folders in git repos: their root and branches. */
  readonly repos: Array<{root: string; branches: string[]}> = [];
  readonly projects: Project[] = [];
  readonly facts: Fact[] = [];
  readonly tags: Tag[] = [];
  readonly workflows: Array<Workflow['workflow']> = [];
  readonly columns: Column[] = [];
  readonly agents: WorkflowAgent[] = [];
  readonly nodes: WorkflowNode[] = [];
  readonly wires: Wire[] = [];
  /**
   * What a Before item moved chain says to a work item moving into a column,
   * by column id: a reason refuses it. Set by a test.
   */
  readonly refusals = new Map<string, string>();
  /** Diffs from folders' snapshots, by `task:<id>` or `item:<id>`. Set by a test. */
  readonly diffs = new Map<string, FolderDiff>();
  /** What approving a task finds would be lost. Set by a test. */
  leftovers: ApproveResult['leftovers'] = {
    uncommitted: [],
    commitsOnNoBranch: 0,
    unsent: [],
  };
  readonly tasks: TaskRecord[] = [];
  readonly questions: Question[] = [];
  readonly milestones: Milestone[] = [];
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
    reduceMotion: boolean | null;
    worktreeRoot: string | null;
  } = {theme: null, textSize: null, reduceMotion: null, worktreeRoot: null};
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
  /** What a board's check exits with and prints, by command. Any other passes. */
  readonly checkResults = new Map<string, {exitCode: number; output: string}>();
  /** Every call made, by path, with its input, in order. */
  readonly calls: Array<{path: string; input: unknown}> = [];

  private readonly status = new Map<
    string,
    {status: SessionStatus; queued: string[]}
  >();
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
  private readonly boardWatchers = new Map<
    string,
    Set<Emit<BoardWorkItem[]>>
  >();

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
      ...this.stamps(),
      ...fields,
    };
    this.projects.push(project);
    return project;
  }

  /** A saved workflow with the default columns, agent and graph. */
  seedWorkflow(name: string, taskId: string | null = null): Workflow {
    const workflow = {
      id: this.id('workflow'),
      name,
      taskId,
      copiedFromId: null,
      ...this.stamps(),
    };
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
      const config = {...node.config};
      for (const key of ['columnId', 'fromColumnId', 'agentId']) {
        const value = config[key];
        if (typeof value === 'string') config[key] = refs.get(value) ?? value;
      }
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
        fromPort: wire.port,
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

  /**
   * What a folder's snapshots now say changed, as `git diff` prints it: the
   * task's combined folder's with `'task'`, or work item `number`'s own.
   * `live` while the folder is still there. The board isn't told: what
   * made the change, like an agent's turn, does that.
   */
  setDiff(
    taskId: string,
    of: 'task' | number,
    patch: string,
    live = true,
    binaries: FolderDiff['binaries'] = [],
  ): void {
    const task = this.task(taskId);
    const key =
      of === 'task'
        ? `task:${task.id}`
        : `item:${this.workItem(taskId, of).id}`;
    this.diffs.set(key, {
      patch,
      live,
      base: {
        branch: of === 'task' ? task.fromBranch : null,
        commit: FAKE_BASE,
      },
      binaries,
    });
  }

  /**
   * A named agent's session for a work item, as the workflow's first Send
   * to it makes one: Build's unless another of the board's agents is named.
   */
  addWorkItemSession(
    taskId: string,
    number: number,
    agentName = 'Build',
  ): Chat {
    const item = this.workItem(taskId, number);
    const task = this.task(taskId);
    const agent = this.boardOf(taskId)?.agents.find(a => a.name === agentName);
    const session: SessionRecord = {
      id: this.id('session'),
      projectId: task.projectId,
      taskId,
      workItemId: item.id,
      agentId: agent?.id ?? null,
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

  /** Sets what a session is doing, as its agent would. */
  setStatus(
    sessionId: string,
    status: SessionStatus,
    queued: string[] = [],
  ): void {
    this.status.set(sessionId, {status, queued});
    this.emitSession(sessionId, {type: 'status', status, queued});
    this.runningChanged(sessionId, status);
    const session = this.session(sessionId);
    if (session.taskId !== null) this.boardChanged(session.taskId);
  }

  /**
   * What the runner logs in a work item's story when an event's chain ran
   * for it: the event, and the nodes it went through in order.
   */
  workflowRan(
    taskId: string,
    number: number,
    event: string,
    nodeIds: string[],
  ): void {
    const item = this.workItem(taskId, number);
    this.log(this.storyOf(item), 'workflow_ran', {event, nodes: nodeIds});
  }

  /** A Send of the board told one of the work item's named agents something, as the runner does. */
  workflowSent(
    taskId: string,
    number: number,
    nodeId: string,
    text: string,
    agentName = 'Build',
  ): Chat {
    const item = this.workItem(taskId, number);
    const agent = this.boardOf(taskId)?.agents.find(a => a.name === agentName);
    // A cleared session is over: the next Send starts a new one.
    const session =
      this.sessions.find(
        s =>
          s.workItemId === item.id &&
          s.agentId === (agent?.id ?? null) &&
          s.clearedAt === null,
      ) ?? this.addWorkItemSession(taskId, number, agentName);
    this.log(session.id, 'prompt', {text, source: {from: 'Workflow', nodeId}});
    return this.chatOf(this.session(session.id));
  }

  /**
   * A Clear session of the board ended a named agent's conversation for the
   * work item, as the runner does: the session is cleared, so the board no
   * longer shows it, and the item's story says so. Nothing if it has none.
   */
  clearSession(taskId: string, number: number, agentName = 'Build'): void {
    const item = this.workItem(taskId, number);
    const agent = this.boardOf(taskId)?.agents.find(a => a.name === agentName);
    const session = this.sessions.find(
      s =>
        s.workItemId === item.id &&
        s.agentId === (agent?.id ?? null) &&
        s.clearedAt === null,
    );
    if (!session) return;
    session.clearedAt = new Date();
    this.log(this.storyOf(item), 'session_cleared', {agent: agentName});
    this.boardChanged(taskId);
  }

  /**
   * A loop the runner stopped at a Send after its rounds, holding back what
   * it would have sent, as the real one does.
   */
  stopLoop(taskId: string, number: number, nodeId: string, rounds = 5): void {
    const item = this.workItem(taskId, number);
    const node = this.nodes.find(n => n.id === nodeId);
    const agentId =
      typeof node?.config.agentId === 'string' ? node.config.agentId : '';
    const agent = this.agents.find(a => a.id === agentId);
    item.heldSend = {
      nodeId,
      agentId,
      text: typeof node?.config.text === 'string' ? node.config.text : '',
      at: new Date().toISOString(),
    };
    this.log(this.storyOf(item), 'loop_stopped', {
      agent: agent?.name ?? '',
      rounds,
    });
    this.boardChanged(taskId);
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
              .map(f => ({...f, tagIds: [...f.tagIds]}));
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
            if (input.label === '') throw new Error('A fact needs a label.');
            const old = this.facts.find(
              f => f.projectId === projectId && f.key === input.key,
            );
            const tagIds = [...(input.tagIds ?? [])];
            if (old) {
              Object.assign(old, {
                label: input.label,
                value: input.value,
                tagIds,
                updatedAt: new Date(),
              });
              return {...old, tagIds: [...old.tagIds]};
            }
            const fact: Fact = {
              id: this.id('fact'),
              projectId,
              key: input.key,
              label: input.label,
              value: input.value,
              tagIds,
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
            return {...fact, tagIds: [...fact.tagIds]};
          }),
          removeFact: call('projects.facts.removeFact', ({projectId, key}) => {
            const at = this.facts.findIndex(
              f => f.projectId === projectId && f.key === key,
            );
            if (at < 0) throw new Error(`The project has no fact "${key}".`);
            this.facts.splice(at, 1);
          }),
        },
        tags: {
          listTags: call('projects.tags.listTags', ({projectId}) => {
            this.project(projectId);
            return this.tags
              .filter(t => t.projectId === projectId)
              .map(t => ({...t}));
          }),
          addTag: call('projects.tags.addTag', ({projectId, name}) => {
            this.project(projectId);
            const tag: Tag = {
              id: this.id('tag'),
              projectId,
              name: this.tagName(projectId, name),
              ...this.stamps(),
            };
            this.tags.push(tag);
            return {...tag};
          }),
          renameTag: call('projects.tags.renameTag', ({id, name}) => {
            const tag = this.tag(id);
            tag.name = this.tagName(tag.projectId, name, id);
            tag.updatedAt = new Date();
          }),
          removeTag: call('projects.tags.removeTag', ({id}) => {
            this.tag(id);
            this.tags.splice(
              this.tags.findIndex(t => t.id === id),
              1,
            );
            for (const fact of this.facts) {
              fact.tagIds = fact.tagIds.filter(t => t !== id);
            }
            for (const item of this.workItems) {
              item.tagIds = item.tagIds.filter(t => t !== id);
            }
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
              `Session ${sessionId} is a work item's, not one of the project's chats.`,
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
          if (session.workItemId !== null) {
            throw new Error(
              `Session ${sessionId} is a work item's, not one of the project's chats.`,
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
        createTask: call('tasks.createTask', ({projectId, ...input}) => {
          const title = input.title.trim();
          if (title === '') throw new Error('A task needs a title.');
          const project = this.project(projectId);
          // As the real one: the workflow and the branch it starts from are
          // checked before the task is made, so a refused one leaves nothing.
          if (input.workflowId !== undefined) this.workflowOf(input.workflowId);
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
            goal: input.goal?.trim() ?? '',
            scope: input.scope?.trim() ?? '',
            type: input.type,
            cancelledAt: null,
            worktreePath: `W:\\worktrees\\${project.key}\\${project.key}-${number}\\combined`,
            approvedAt: null,
            fromBranch: input.from?.trim() || project.baseBranch,
            ...this.stamps(),
          };
          this.tasks.push(task);
          const workflow =
            input.workflowId ?? this.workflows.find(w => w.taskId === null)?.id;
          if (workflow) this.copyWorkflow(workflow, task.id);
          return this.stateOf(task);
        }),
        updateTask: call('tasks.updateTask', ({id, ...edit}) => {
          const task = this.task(id);
          if (edit.title !== undefined) {
            if (edit.title.trim() === '')
              throw new Error('A task needs a title.');
            edit.title = edit.title.trim();
          }
          Object.assign(task, edit, {updatedAt: new Date()});
        }),
        cancelTask: call('tasks.cancelTask', ({id}) => {
          this.task(id).cancelledAt = new Date();
        }),
        restoreTask: call('tasks.restoreTask', ({id}) => {
          this.task(id).cancelledAt = null;
        }),
        removeTask: call('tasks.removeTask', ({id}) => {
          this.task(id);
          this.tasks.splice(
            this.tasks.findIndex(t => t.id === id),
            1,
          );
        }),
        approveTask: call('tasks.approveTask', ({id, anyway}) => {
          const task = this.task(id);
          const none = {uncommitted: [], commitsOnNoBranch: 0, unsent: []};
          if (task.approvedAt !== null)
            return {approved: true, leftovers: none};
          const {uncommitted, commitsOnNoBranch, unsent} = this.leftovers;
          const any =
            uncommitted.length > 0 ||
            commitsOnNoBranch > 0 ||
            unsent.length > 0;
          if (any && !anyway) {
            return {
              approved: false,
              leftovers: structuredClone(this.leftovers),
            };
          }
          task.approvedAt = new Date();
          task.worktreePath = null;
          return {approved: true, leftovers: none};
        }),
        taskDiff: call('tasks.taskDiff', ({id}) => {
          const task = this.task(id);
          return (
            this.diffs.get(`task:${id}`) ?? {
              patch: '',
              live: true,
              base: {branch: task.fromBranch, commit: FAKE_BASE},
              binaries: [],
            }
          );
        }),
        questions: {
          listQuestions: call('tasks.questions.listQuestions', ({taskId}) =>
            this.byTask(this.questions, taskId),
          ),
          askQuestion: call(
            'tasks.questions.askQuestion',
            ({taskId, ...input}) => {
              this.task(taskId);
              if (input.text.trim() === '')
                throw new Error('A question needs its text.');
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
                workItemId: null,
                sessionId: null,
                ...this.stamps(),
              };
              this.questions.push(question);
              return question;
            },
          ),
          answerQuestion: call(
            'tasks.questions.answerQuestion',
            ({taskId, number, answer}) => {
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
                updatedAt: new Date(),
              });
              // As the real one, the session that asked hears the answer.
              if (question.sessionId !== null) {
                const said = [
                  ...options.flatMap(at => question.options[at]?.label ?? []),
                  ...(text === null ? [] : [text]),
                ].join(', ');
                this.log(question.sessionId, 'question_answered', {
                  number,
                  answer: said,
                });
              }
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
            },
          ),
          removeGoal: call('tasks.goals.removeGoal', ({taskId, number}) => {
            const goal = this.numbered(this.goals, taskId, number, 'goal G');
            this.remove(this.goals, goal);
            for (const item of this.workItems) {
              item.goalIds = item.goalIds.filter(g => g !== goal.id);
            }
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
              const board = this.boardOf(taskId);
              const first = board?.columns.find(
                c => c.category === 'unstarted',
              );
              const item: WorkItem = {
                id: this.id('item'),
                taskId,
                number: this.nextNumber(this.workItems, taskId),
                title: input.title.trim(),
                description: input.description ?? '',
                columnId: first?.id ?? board?.columns[0]?.id ?? null,
                milestoneId: this.milestoneId(taskId, input.milestone),
                goalIds: this.goalIds(taskId, input.goals),
                tagIds: input.tagIds ?? [],
                outcome: null,
                worktreePath: null,
                sendCounts: {},
                heldSend: null,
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
              if (edit.tagIds !== undefined) item.tagIds = edit.tagIds;
              item.updatedAt = new Date();
              this.boardChanged(taskId);
            },
          ),
          itemDiff: call('tasks.workItems.itemDiff', ({taskId, number}) => {
            const item = this.workItem(taskId, number);
            return (
              this.diffs.get(`item:${item.id}`) ?? {
                patch: '',
                live: true,
                base: {branch: null, commit: FAKE_BASE},
                binaries: [],
              }
            );
          }),
          listEvents: call('tasks.workItems.listEvents', ({taskId, number}) => {
            const item = this.workItem(taskId, number);
            return this.eventsOf(item);
          }),
          removeWorkItem: call(
            'tasks.workItems.removeWorkItem',
            ({taskId, number}) => {
              this.remove(this.workItems, this.workItem(taskId, number));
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
          getBoard: call('tasks.board.getBoard', ({taskId}) =>
            this.boardOf(taskId),
          ),
          listWorkItems: call('tasks.board.listWorkItems', ({taskId}) =>
            this.boardItems(taskId),
          ),
          watchBoard: ({taskId}, emit) => {
            this.calls.push({path: 'tasks.board.watchBoard', input: {taskId}});
            emit(this.boardItems(taskId));
            const watchers = this.boardWatchers.get(taskId) ?? new Set();
            this.boardWatchers.set(taskId, watchers);
            watchers.add(emit);
            return () => watchers.delete(emit);
          },
          moveWorkItem: call(
            'tasks.board.moveWorkItem',
            ({taskId, number, to}) => {
              const item = this.workItem(taskId, number);
              const board = this.boardOf(taskId);
              const wanted = to.trim().toLowerCase();
              const column = board?.columns.find(
                c => c.id === to || c.name.toLowerCase() === wanted,
              );
              if (!board || !column) {
                throw new Error(
                  `W${number} can't go to "${to.trim()}": the board has no such column. Its columns are: ${(board?.columns ?? []).map(c => c.name).join(', ')}.`,
                );
              }
              item.sendCounts = {};
              return this.move(item, column, 'person');
            },
          ),
          moveChecks: call('tasks.board.moveChecks', ({taskId, number}) => {
            const item = this.workItem(taskId, number);
            const out: Record<string, string | null> = {};
            for (const column of this.boardOf(taskId)?.columns ?? []) {
              out[column.id] =
                column.id === item.columnId
                  ? null
                  : (this.refusals.get(column.id) ?? null);
            }
            return out;
          }),
          startWorkItems: call(
            'tasks.board.startWorkItems',
            ({taskId, numbers}) =>
              // As the default workflow's Start: from the first not-started
              // column into the first started one.
              [...new Set(numbers)].map(number => {
                const item = this.workItem(taskId, number);
                const board = this.boardOf(taskId);
                const watched = board?.columns.find(
                  c => c.category === 'unstarted',
                );
                const into = board?.columns.find(c => c.category === 'started');
                if (!into || item.columnId !== watched?.id) {
                  return {
                    number,
                    started: false,
                    reason: 'Nothing in the workflow moved it.',
                  };
                }
                item.sendCounts = {};
                const moved = this.move(item, into, 'workflow');
                return moved.moved
                  ? {number, started: true, reason: null}
                  : {number, started: false, reason: moved.refusal};
              }),
          ),
          commentOnWorkItem: call(
            'tasks.board.commentOnWorkItem',
            ({taskId, number, text, images = []}) => {
              const item = this.workItem(taskId, number);
              const said = text.trim();
              if (said === '' && images.length === 0)
                throw new Error('A comment needs something to say.');
              item.sendCounts = {};
              this.log(this.storyOf(item), 'comment', {
                text: said,
                ...(images.length > 0 && {images}),
              });
              this.boardChanged(taskId);
            },
          ),
          keepGoing: call('tasks.board.keepGoing', ({taskId, number}) => {
            const item = this.workItem(taskId, number);
            const held = item.heldSend;
            if (held === null) return;
            item.heldSend = null;
            item.sendCounts = {[held.nodeId]: 1};
            const session =
              this.sessions.find(
                s => s.workItemId === item.id && s.agentId === held.agentId,
              ) ?? this.addWorkItemSession(taskId, number);
            this.log(session.id, 'prompt', {
              text: held.text,
              source: {from: 'Workflow', nodeId: held.nodeId},
            });
            this.boardChanged(taskId);
          }),
          stopHere: call('tasks.board.stopHere', ({taskId, number}) => {
            const item = this.workItem(taskId, number);
            if (item.heldSend === null) return;
            item.heldSend = null;
            item.sendCounts = {};
            this.boardChanged(taskId);
          }),
        },
      },
      workflows: {
        listWorkflows: call('workflows.listWorkflows', () =>
          this.workflows
            .filter(w => w.taskId === null)
            .map(w => ({
              ...w,
              usedBy: this.workflows.filter(
                b => b.copiedFromId === w.id && b.taskId !== null,
              ).length,
            })),
        ),
        duplicateWorkflow: call('workflows.duplicateWorkflow', ({id, name}) => {
          const {workflow} = this.workflowOf(id);
          if (name !== undefined && name.trim() === '') {
            throw new Error('A workflow needs a name.');
          }
          return this.copyWorkflow(
            id,
            null,
            name?.trim() ?? `${workflow.name} copy`,
          ).workflow;
        }),
        previewSend: call(
          'workflows.previewSend',
          ({workflowId, nodeId, number}) =>
            this.previewSend(workflowId, nodeId, number),
        ),
        getWorkflow: call('workflows.getWorkflow', ({id}) =>
          this.workflowOf(id),
        ),
        problems: call('workflows.problems', ({id}) =>
          this.problemsOf(this.workflowOf(id)),
        ),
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
            taskId: null,
            copiedFromId: null,
            ...this.stamps(),
          };
          this.workflows.push(workflow);
          for (const [type, y] of [
            ['start', 0],
            ['end', 280],
          ] as const) {
            this.nodes.push({
              id: this.id('node'),
              workflowId: workflow.id,
              kind: 'event',
              type,
              config: type === 'start' ? {columnId: null} : {},
              x: 0,
              y,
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
          const {workflow} = this.workflowOf(id);
          // A board goes only with its task.
          if (workflow.taskId !== null) {
            throw new Error(`There is no workflow "${id}".`);
          }
          if (this.workflows.filter(w => w.taskId === null).length === 1) {
            throw new Error("The last workflow can't be removed.");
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
            if (this.workItems.some(w => w.columnId === id)) {
              throw new Error(
                'Work items are in that column. Move them out before removing it.',
              );
            }
            this.remove(this.columns, column);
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
                scope: input.scope ?? 'item',
                instructions: input.instructions?.trim() ?? '',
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
            if (info.fixed) {
              throw new Error(
                `"${info.label}" is always on the canvas, once: it can't be added or removed.`,
              );
            }
            const node: WorkflowNode = {
              id: this.id('node'),
              workflowId,
              kind: info.kind,
              type: info.type,
              config: {...info.defaults, ...input.config},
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
            }
            node.updatedAt = new Date();
          }),
          removeNode: call('workflows.nodes.removeNode', ({id}) => {
            const node = this.nodes.find(n => n.id === id);
            if (!node) throw new Error(`The workflow has no node "${id}".`);
            const info = NODE_TYPES.find(t => t.type === node.type);
            if (info?.fixed) {
              throw new Error(
                `"${info.label}" is always on the canvas, once: it can't be added or removed.`,
              );
            }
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
            if (to.kind === 'event') {
              throw new Error(
                'Nothing is wired into an event: it starts a chain.',
              );
            }
            const info = NODE_TYPES.find(t => t.type === from.type);
            if (!info?.ports.includes(input.fromPort)) {
              throw new Error(
                `${info?.label ?? from.type} has no way out called "${input.fromPort}".`,
              );
            }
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

  private tag(id: string): Tag {
    const tag = this.tags.find(t => t.id === id);
    if (!tag) throw new Error(`There is no tag "${id}".`);
    return tag;
  }

  private tagName(projectId: string, name: string, self?: string): string {
    const trimmed = name.trim();
    if (trimmed === '') throw new Error('A tag needs a name.');
    if (
      this.tags.some(
        t => t.projectId === projectId && t.name === trimmed && t.id !== self,
      )
    ) {
      throw new Error(`The project already has a tag "${trimmed}".`);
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
    const items = this.byTask(this.workItems, task.id);
    const columns = this.boardOf(task.id)?.columns ?? [];
    return {
      ...task,
      key: `${project.key}-${task.number}`,
      status: statusOf(task, items, columns),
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

  private boardOf(taskId: string): Workflow | null {
    const board = this.workflows.find(w => w.taskId === taskId);
    return board ? this.workflowOf(board.id) : null;
  }

  private dropWorkflow(id: string): void {
    const {workflow, columns, agents, nodes, wires} = this.workflowOf(id);
    this.remove(this.workflows, workflow);
    for (const c of columns) this.remove(this.columns, c);
    for (const a of agents) this.remove(this.agents, a);
    for (const n of nodes) this.remove(this.nodes, n);
    for (const w of wires) this.remove(this.wires, w);
  }

  /**
   * What a Send tells its agent, shaped as the real preview: what only a
   * task's work item can say, then its role, then the message.
   */
  private previewSend(
    workflowId: string,
    nodeId: string,
    number?: number,
  ): SendPreview {
    const whole = this.workflowOf(workflowId);
    const node = whole.nodes.find(n => n.id === nodeId);
    if (node?.type !== 'send') {
      throw new Error(`The workflow has no node "${nodeId}".`);
    }
    const agent = whole.agents.find(a => a.id === node.config.agentId);
    const template =
      typeof node.config.text === 'string' ? node.config.text : '';
    const role = agent?.instructions
      ? `## Your role as ${agent.name}\n${agent.instructions}`
      : '';
    const taskId = whole.workflow.taskId;
    if (!agent || taskId === null || number === undefined) {
      return {tukod: null, agent: role, message: template};
    }
    const task = this.task(taskId);
    const item = this.workItem(taskId, number);
    const key = this.stateOf(task).key;
    const project = this.projects.find(p => p.id === task.projectId);
    // The context blocks, shaped as the real ones begin.
    const filled = template
      .replaceAll('{project}', `# Project: ${project?.name ?? ''}`)
      .replaceAll('{rules}', `# Rules of ${project?.name ?? ''}`)
      .replaceAll('{task}', `# Task ${key}: ${task.title}`)
      .replaceAll('{item}', `# W${item.number} of ${key}\nTitle: ${item.title}`)
      .replaceAll('{item.number}', String(item.number))
      .replaceAll('{item.title}', item.title)
      .replaceAll('{task.key}', key)
      .replaceAll('{task.title}', task.title);
    return {
      tukod: `You are ${agent.name}, an agent in tukod, on ${key}.`,
      // Its session starts with its role only.
      agent: role,
      message:
        agent.scope === 'task'
          ? `About W${item.number}, "${item.title}":\n\n${filled}`
          : filled,
    };
  }

  /** A copy of a workflow whole, its parts pointing at the copied ones. */
  private copyWorkflow(
    fromId: string,
    taskId: string | null,
    name?: string,
  ): Workflow {
    const from = this.workflowOf(fromId);
    const workflow = {
      id: this.id('workflow'),
      name: name ?? from.workflow.name,
      taskId,
      copiedFromId: fromId,
      ...this.stamps(),
    };
    this.workflows.push(workflow);
    const ids = new Map<string, string>();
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
    for (const node of from.nodes) {
      const id = this.id('node');
      ids.set(node.id, id);
      const config = {...node.config};
      for (const key of ['columnId', 'fromColumnId', 'agentId']) {
        const value = config[key];
        if (typeof value === 'string') config[key] = ids.get(value) ?? value;
      }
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
        toNodeId: ids.get(wire.toNodeId)!,
        ...this.stamps(),
      });
    }
    return this.workflowOf(workflow.id);
  }

  /** What is wrong with a workflow, as the real check finds it, errors first. */
  private problemsOf({
    columns,
    agents,
    nodes,
    wires,
  }: Workflow): WorkflowProblem[] {
    const problems: WorkflowProblem[] = [];
    if (!columns.some(c => c.category === 'unstarted')) {
      problems.push({
        level: 'error',
        message: 'No column for new work items.',
        fix: 'Mark a column "Not started": new work items land in the first one.',
      });
    }
    if (!columns.some(c => c.category === 'done')) {
      problems.push({
        level: 'error',
        message: 'No done column.',
        fix: 'Mark a column "Done", so work items and the task can finish.',
      });
    }
    const next = (id: string) =>
      wires.filter(w => w.fromNodeId === id).map(w => w.toNodeId);
    const reached = new Set<string>();
    const queue = nodes
      .filter(n => n.kind === 'event' && n.type !== 'before_item_moved')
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
        message:
          'No agent is ever sent anything, so nothing happens to work items.',
        fix: 'Wire an event, like On item moved, through to a Send.',
      });
    }
    for (const node of nodes) {
      const agentId = node.config.agentId;
      if (
        (node.type === 'send' ||
          node.type === 'agent_is' ||
          node.type === 'clear_session') &&
        (typeof agentId !== 'string' || !agents.some(a => a.id === agentId))
      ) {
        problems.push({
          level: 'error',
          message: `${NODE_TYPES.find(t => t.type === node.type)?.label ?? node.type} has no agent.`,
          fix: 'Pick one of the named agents.',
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

  private boardItems(taskId: string): BoardWorkItem[] {
    return this.byTask(this.workItems, taskId).map(item => {
      // A cleared session is no longer its agent's.
      const sessions = this.sessions.filter(
        s =>
          s.workItemId === item.id &&
          s.agentId !== null &&
          s.clearedAt === null,
      );
      const cases = this.testCases.filter(t => t.workItemId === item.id);
      return {
        ...item,
        sessions: sessions.map(s => this.chatOf(s)),
        failure: this.failureOf(item),
        tests: {
          passed: cases.filter(t => t.status === 'passed').length,
          total: cases.length,
        },
        held: item.heldSend,
      };
    });
  }

  /**
   * What last went wrong with a work item, as the real board reads it: a
   * held loop, or the latest refusal, stuck turn or stopped loop, unless a
   * move or a prompt came after it.
   */
  private failureOf(item: WorkItem): BoardWorkItem['failure'] {
    if (item.heldSend !== null) {
      return {
        message: 'The workflow stopped a loop. Keep going?',
        at: new Date(item.heldSend.at),
      };
    }
    const last = this.events.findLast(
      e => e.workItemId === item.id && FAILURE_EVENTS.includes(e.type),
    );
    if (last === undefined || last.type === 'moved' || last.type === 'prompt') {
      return null;
    }
    const {message, to} = (last.data ?? {}) as {
      message?: unknown;
      to?: unknown;
    };
    const said =
      typeof message === 'string' ? message : 'The workflow stopped a loop.';
    return {
      message:
        last.type === 'move_refused' && typeof to === 'string'
          ? `Move to ${to} refused: ${said}`
          : said,
      at: last.createdAt,
    };
  }

  /** The work item's story: where the board logs what happens to it. */
  private storyOf(item: WorkItem): string {
    const story = this.sessions.find(
      s => s.workItemId === item.id && s.agentId === null,
    );
    if (story) return story.id;
    const task = this.task(item.taskId);
    const session: SessionRecord = {
      id: this.id('session'),
      projectId: task.projectId,
      taskId: task.id,
      workItemId: item.id,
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

  /** Everything logged for a work item, each with who it's from. */
  private eventsOf(item: WorkItem): WorkItemEvent[] {
    return this.events
      .filter(e => e.workItemId === item.id)
      .map(e => {
        const session = this.sessions.find(s => s.id === e.sessionId);
        const agent = this.agents.find(a => a.id === session?.agentId);
        return {...e, author: agent?.name ?? 'tukod'};
      });
  }

  /**
   * Moves the work item to the column unless the test's refusal for that
   * column says no, as the real board does: the move or refusal goes in its
   * story, and moving into the first started column sends Build its prompt,
   * as the default workflow does. Its agent's turn isn't run.
   */
  private move(
    item: WorkItem,
    to: Column,
    by: 'person' | 'workflow' | 'agent',
  ): {moved: boolean; columnId: string | null; refusal: string | null} {
    if (item.columnId === to.id) {
      return {moved: false, columnId: item.columnId, refusal: null};
    }
    const from = this.columns.find(c => c.id === item.columnId);
    const refusal = this.refusals.get(to.id) ?? null;
    const story = this.storyOf(item);
    if (refusal !== null) {
      this.log(story, 'move_refused', {
        from: from?.name ?? null,
        to: to.name,
        by,
        message: refusal,
      });
      this.boardChanged(item.taskId);
      return {moved: false, columnId: item.columnId, refusal};
    }
    item.columnId = to.id;
    item.updatedAt = new Date();
    this.log(story, 'moved', {
      from: from?.name ?? null,
      to: to.name,
      colors: {from: from?.color ?? null, to: to.color},
      by,
    });
    const board = this.boardOf(item.taskId);
    if (board?.columns.find(c => c.category === 'started')?.id === to.id) {
      const build =
        this.sessions.find(
          s => s.workItemId === item.id && s.agentId === board.agents[0]?.id,
        )?.id ?? this.addWorkItemSession(item.taskId, item.number).id;
      this.log(build, 'prompt', {
        text: `Do W${item.number}, "${item.title}".`,
        source: {from: 'Workflow'},
      });
    }
    this.boardChanged(item.taskId);
    return {moved: true, columnId: to.id, refusal: null};
  }

  private boardChanged(taskId: string): void {
    const watchers = this.boardWatchers.get(taskId);
    if (!watchers || watchers.size === 0) return;
    const items = this.boardItems(taskId);
    for (const emit of watchers) emit(items);
  }

  // Sessions.

  /** The settings as they apply now: each as saved, or its default. */
  private appSettings(): AppSettings {
    return {
      theme: this.settings.theme ?? 'dark',
      textSize: this.settings.textSize ?? 'normal',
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
      const item = this.workItems.find(i => i.id === session.workItemId);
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
      workItemId: null,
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
  private log(sessionId: string, type: string, data: unknown): SessionEvent {
    const event = {
      id: this.id('event'),
      sessionId,
      seq: this.events.filter(e => e.sessionId === sessionId).length + 1,
      createdAt: new Date(),
      type,
      data,
      workItemId:
        this.sessions.find(s => s.id === sessionId)?.workItemId ?? null,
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
    // The board shows what refused or failed a move, until a move after it.
    if (FAILURE_EVENTS.includes(type)) {
      const session = this.sessions.find(s => s.id === sessionId);
      if (session?.taskId) this.boardChanged(session.taskId);
    }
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
        const {queued} = this.statusOf(sessionId);
        this.log(sessionId, 'permission_asked', {
          toolCallId: step.toolCallId,
          toolCall: {id: step.toolCallId, title: step.title},
        });
        this.setStatus(sessionId, 'waiting', queued);
        return new Promise(resolve => {
          this.permissions.set(`${sessionId}:${step.toolCallId}`, decision => {
            this.permissions.delete(`${sessionId}:${step.toolCallId}`);
            this.log(sessionId, 'permission', {
              toolCallId: step.toolCallId,
              decision,
              request: {},
            });
            this.setStatus(
              sessionId,
              'working',
              this.statusOf(sessionId).queued,
            );
            resolve();
          });
        });
      }
    }
  }

  private async send(input: {
    sessionId: string;
    text: string;
    whenBusy?: 'queue' | 'interrupt' | undefined;
    view?: string | undefined;
    images?: Array<{mimeType: string; data: string}> | undefined;
  }) {
    const {sessionId, text, view, images = []} = input;
    const session = this.session(sessionId);
    // Its first message starts the agent's conversation.
    session.agentSessionId ??= `agent-${sessionId}`;
    const {status, queued} = this.statusOf(sessionId);
    if (status !== 'idle') {
      if (input.whenBusy === 'interrupt') this.stop(sessionId);
      else {
        this.setStatus(sessionId, status, [...queued, text]);
        return 'end_turn' as const;
      }
    }
    // As the real one, the agent hears where the person is only when it changed.
    const told = this.toldViews.get(sessionId);
    const tell = view !== undefined && view !== told;
    if (tell) this.toldViews.set(sessionId, view);
    this.log(sessionId, 'prompt', {
      text,
      ...(tell && {context: `The person is looking at ${view}.`}),
      ...(images.length > 0 && {images}),
    });
    this.setStatus(sessionId, 'working');
    const turn = this.turns.get(sessionId)?.shift() ?? {steps: [], held: false};
    for (const step of turn.steps) await this.runStep(sessionId, step);
    if (turn.held) {
      await new Promise<void>(resolve => this.releases.set(sessionId, resolve));
      this.releases.delete(sessionId);
    }
    if (this.statusOf(sessionId).status === 'idle') return 'cancelled' as const;
    this.log(sessionId, 'stop', {stopReason: 'end_turn'});
    this.setStatus(sessionId, 'idle');
    return 'end_turn' as const;
  }

  private stop(sessionId: string): void {
    if (this.statusOf(sessionId).status === 'idle') return;
    this.log(sessionId, 'cancel', {});
    this.log(sessionId, 'stop', {stopReason: 'cancelled'});
    this.setStatus(sessionId, 'idle');
    this.release(sessionId);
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
