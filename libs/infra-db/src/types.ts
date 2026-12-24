// The contract every database adapter implements. Nothing in this file knows
// which database is behind it. Ids are strings the adapter generates, so any
// engine can store them.

/** When a record was made, and last changed. The repositories set both. */
export interface Timestamps {
  createdAt: Date;
  /** The same as `createdAt` until it first changes. */
  updatedAt: Date;
}

export interface ProjectRecord extends Timestamps {
  id: string;
  name: string;
  /** Short and unique, like `TUK`. Its tasks are named from it: TUK-12. */
  key: string;
  /**
   * The repo's top folder: where its agents start, and what git works in. No
   * two projects share one.
   */
  path: string;
  /**
   * Other folders its agents may work in, in order, each a full path. They
   * are only handed to the agent; tukod does nothing else with them.
   */
  folders: string[];
  /** The branch tickets start from, like `dev`. */
  baseBranch: string;
  /** The workflow its board runs on. `null` while it has none. */
  workflowId: string | null;
}

/** A new project. With no folders given, it has none. */
export type NewProject = Pick<
  ProjectRecord,
  'name' | 'key' | 'path' | 'baseBranch'
> &
  Partial<Pick<ProjectRecord, 'folders' | 'workflowId'>>;

export type ProjectChanges = Partial<
  Pick<ProjectRecord, 'name' | 'folders' | 'workflowId'>
>;

/** A count per project that only goes up: 1, 2, 3, … */
export interface CounterRepository {
  /** One more than the project's last, saved in one step. The first is 1. */
  nextCounter(projectId: string): Promise<number>;
}

export interface ProjectRepository {
  createProject(project: NewProject): Promise<ProjectRecord>;
  getProject(id: string): Promise<ProjectRecord | null>;
  getProjectByPath(path: string): Promise<ProjectRecord | null>;
  getProjectByKey(key: string): Promise<ProjectRecord | null>;
  /** By name, ignoring case. */
  listProjects(): Promise<ProjectRecord[]>;
  /** `false` if there is no such project. */
  updateProject(id: string, changes: ProjectChanges): Promise<boolean>;
  /**
   * Everything of the project goes with it: facts, labels, columns, tasks and
   * sessions. `false` if there is no such project.
   */
  deleteProject(id: string): Promise<boolean>;
}

/** One .env file of an env. */
export interface EnvFile {
  /** From the project's folder, with forward slashes: `.env`, `api/.env`. */
  path: string;
  text: string;
}

/**
 * The .env files a task can get in place of the project's own, under a name,
 * like Local. The project's own are Default, which isn't one of these.
 */
export interface EnvRecord extends Timestamps {
  id: string;
  projectId: string;
  /** Unique within the project. */
  name: string;
  files: EnvFile[];
}

export type NewEnv = Pick<EnvRecord, 'projectId' | 'name' | 'files'>;
export type EnvChanges = Partial<Pick<EnvRecord, 'name' | 'files'>>;

export interface EnvRepository {
  createEnv(env: NewEnv): Promise<EnvRecord>;
  getEnv(id: string): Promise<EnvRecord | null>;
  /** By name, ignoring case. */
  listEnvsByProject(projectId: string): Promise<EnvRecord[]>;
  /** `false` if there is no such env. */
  updateEnv(id: string, changes: EnvChanges): Promise<boolean>;
  /** Tasks that had it have none after. `false` if there is no such env. */
  deleteEnv(id: string): Promise<boolean>;
}

/** A file git ignores that a project's tasks get too, by its path. */
export interface ProjectFileRecord extends Timestamps {
  id: string;
  projectId: string;
  /** From the project's folder, with forward slashes. Unique within it. */
  path: string;
}

export interface ProjectFileRepository {
  createFile(
    file: Pick<ProjectFileRecord, 'projectId' | 'path'>,
  ): Promise<ProjectFileRecord>;
  getFile(id: string): Promise<ProjectFileRecord | null>;
  /** By path. */
  listFilesByProject(projectId: string): Promise<ProjectFileRecord[]>;
  /** Its versions go with it. `false` if there is no such file. */
  deleteFile(id: string): Promise<boolean>;
}

/**
 * What a task can get at a file's path in place of the project's own, under
 * a name. The project's own is Default, which isn't one of these.
 */
export interface FileVersionRecord extends Timestamps {
  id: string;
  fileId: string;
  /** Unique within the file. */
  name: string;
  content: Uint8Array;
}

/** A version without what is in it. */
export type FileVersionInfo = Omit<FileVersionRecord, 'content'> & {
  /** In bytes. */
  size: number;
};

export type NewFileVersion = Pick<
  FileVersionRecord,
  'fileId' | 'name' | 'content'
>;
export type FileVersionChanges = Partial<
  Pick<FileVersionRecord, 'name' | 'content'>
>;

export interface FileVersionRepository {
  createVersion(version: NewFileVersion): Promise<FileVersionRecord>;
  getVersion(id: string): Promise<FileVersionRecord | null>;
  /** By name, ignoring case. */
  listVersionsByFile(fileId: string): Promise<FileVersionInfo[]>;
  /** `false` if there is no such version. */
  updateVersion(id: string, changes: FileVersionChanges): Promise<boolean>;
  /** `false` if there is no such version. */
  deleteVersion(id: string): Promise<boolean>;
}

/**
 * One thing worth knowing about a project, like its language, a command or a
 * rule. Its key's first part, before any dot, is its section.
 */
export interface FactRecord extends Timestamps {
  id: string;
  projectId: string;
  /** Unique within the project, like `glance.language` or `rule.no-xero`. */
  key: string;
  /** What's shown, like `Language`, a folder's path, or the rule itself. */
  label: string;
  value: string;
  /** The project's labels it is about, in the order given. None means all of it. */
  labelIds: string[];
  /** Its place in the project's list: 1, 2, 3, … */
  position: number;
}

export type NewFact = Pick<
  FactRecord,
  'projectId' | 'key' | 'label' | 'value' | 'labelIds'
>;

export interface FactRepository {
  /**
   * Adds the fact at the end of its project's list, or replaces the one with
   * its key, which keeps its place and when it was made. All in one step.
   */
  upsertFact(fact: NewFact): Promise<FactRecord>;
  getFactByKey(projectId: string, key: string): Promise<FactRecord | null>;
  /** In their order. */
  listFactsByProject(projectId: string): Promise<FactRecord[]>;
  /** `false` if there is no such fact. */
  deleteFact(id: string): Promise<boolean>;
}

export interface LabelRecord extends Timestamps {
  id: string;
  projectId: string;
  /** Unique within the project. */
  name: string;
}

export type NewLabel = Pick<LabelRecord, 'projectId' | 'name'>;

export type LabelChanges = Pick<LabelRecord, 'name'>;

export interface LabelRepository {
  createLabel(label: NewLabel): Promise<LabelRecord>;
  getLabel(id: string): Promise<LabelRecord | null>;
  getLabelByName(projectId: string, name: string): Promise<LabelRecord | null>;
  /** By name, ignoring case. */
  listLabelsByProject(projectId: string): Promise<LabelRecord[]>;
  /** `false` if there is no such label. */
  updateLabel(id: string, changes: LabelChanges): Promise<boolean>;
  /** Also takes the label off every fact and work item. `false` if there is no such label. */
  deleteLabel(id: string): Promise<boolean>;
}

/** What a column means for its tickets: not started, started, or done. */
export type ColumnCategory = 'unstarted' | 'started' | 'done';

/** A column's colour, by name, from a palette that works in light and dark. */
export type ColumnColor =
  | 'gray'
  | 'red'
  | 'orange'
  | 'amber'
  | 'green'
  | 'teal'
  | 'blue'
  | 'indigo'
  | 'purple'
  | 'pink';

/**
 * A workflow: its columns, its named agents, and the graph of nodes that
 * says what happens to a ticket. A project's board runs on one, live: a
 * change to it reaches every project on it.
 */
export interface WorkflowRecord extends Timestamps {
  id: string;
  name: string;
}

export type NewWorkflow = Pick<WorkflowRecord, 'name'>;

export type WorkflowChanges = Pick<WorkflowRecord, 'name'>;

/** A place a ticket can be in: one column of a workflow. */
export interface ColumnRecord extends Timestamps {
  id: string;
  workflowId: string;
  name: string;
  /** Its place on the board, left to right: 1, 2, 3, … */
  position: number;
  /** Not started (new tickets land in the first such), started, or done. */
  category: ColumnCategory;
  /** How it shows: on the board, in the workflow editor, and on its tickets. */
  color: ColumnColor;
}

export type NewColumn = Omit<
  ColumnRecord,
  'id' | 'position' | keyof Timestamps
>;

export type ColumnChanges = Partial<
  Omit<NewColumn, 'workflowId'> & Pick<ColumnRecord, 'position'>
>;

export interface ColumnRepository {
  /** Adds it at the right end of its workflow, in one step. */
  createColumn(column: NewColumn): Promise<ColumnRecord>;
  getColumn(id: string): Promise<ColumnRecord | null>;
  /** Left to right. */
  listColumnsByWorkflow(workflowId: string): Promise<ColumnRecord[]>;
  /** `false` if there is no such column. */
  updateColumn(id: string, changes: ColumnChanges): Promise<boolean>;
  /**
   * Puts it at this place, 1 to the number of columns, the others closing up
   * around it, in one step. Past either end, it goes to that end. `false` if
   * there is no such column.
   */
  moveColumn(id: string, to: number): Promise<boolean>;
  /** It can't go while tickets are in it. */
  deleteColumn(id: string): Promise<boolean>;
}

/**
 * One of a workflow's named agents, like Build or Reviewer: which agent runs
 * it and how, and what its role is. It's only a definition: each ticket has
 * its own session of it, started the first time something is sent to it.
 */
export interface WorkflowAgentRecord extends Timestamps {
  id: string;
  workflowId: string;
  name: string;
  /** Its place in the workflow's list: 1, 2, 3, … */
  position: number;
  /** The agent profile that runs it, like `claude-code`. */
  agent: string;
  /** The agent's mode, like `auto`. `null` leaves the agent's own default. */
  mode: string | null;
  /** The agent's model. `null` leaves the agent's own default. */
  model: string | null;
  /** How hard it thinks. `null` leaves the agent's own default. */
  effort: string | null;
  /** Its role, added to what every agent is told. */
  instructions: string;
  /**
   * Whether its coding agent compacts the conversation on its own as it
   * fills. `null` leaves the coding agent's default.
   */
  autoCompact: AutoCompact | null;
}

export type NewWorkflowAgent = Omit<
  WorkflowAgentRecord,
  'id' | 'position' | keyof Timestamps
>;

export type WorkflowAgentChanges = Partial<
  Omit<NewWorkflowAgent, 'workflowId'> & Pick<WorkflowAgentRecord, 'position'>
>;

export interface WorkflowAgentRepository {
  /** Adds it at the end of its workflow's list, in one step. */
  createAgent(agent: NewWorkflowAgent): Promise<WorkflowAgentRecord>;
  getAgent(id: string): Promise<WorkflowAgentRecord | null>;
  /** In the list's order. */
  listAgentsByWorkflow(workflowId: string): Promise<WorkflowAgentRecord[]>;
  /** `false` if there is no such agent. */
  updateAgent(id: string, changes: WorkflowAgentChanges): Promise<boolean>;
  /** Its sessions stay, no longer an agent's. */
  deleteAgent(id: string): Promise<boolean>;
}

/** What a node of a workflow's graph is: an event, a condition or an action. */
export type NodeKind = 'event' | 'condition' | 'action';

/**
 * A node's way out. A check has `yes` and `no`. A switch has one for each
 * choice ticked in it, named by the choice, like a column's id or `idle`, and
 * `other`. Everything else has `out`.
 */
export type NodePort = string;

/**
 * One small panel of a workflow's graph. Its `type` says which event,
 * condition or action it is, and `config` holds its settings; ids of the
 * workflow's columns and agents in it are kept under `columnId`, `columnIds`,
 * `agentId` and `agentIds`.
 */
export interface WorkflowNodeRecord extends Timestamps {
  id: string;
  workflowId: string;
  kind: NodeKind;
  type: string;
  config: Record<string, unknown>;
  /** Where it sits on the canvas. */
  x: number;
  y: number;
}

export type NewWorkflowNode = Omit<WorkflowNodeRecord, 'id' | keyof Timestamps>;

export type WorkflowNodeChanges = Partial<
  Pick<WorkflowNodeRecord, 'config' | 'x' | 'y'>
>;

export interface WorkflowNodeRepository {
  createNode(node: NewWorkflowNode): Promise<WorkflowNodeRecord>;
  getNode(id: string): Promise<WorkflowNodeRecord | null>;
  /** In the order they were made. */
  listNodesByWorkflow(workflowId: string): Promise<WorkflowNodeRecord[]>;
  /** `false` if there is no such node. */
  updateNode(id: string, changes: WorkflowNodeChanges): Promise<boolean>;
  /** Its wires go with it. */
  deleteNode(id: string): Promise<boolean>;
}

/** An arrow from one node's way out to another node. It carries the ticket. */
export interface WireRecord extends Timestamps {
  id: string;
  workflowId: string;
  fromNodeId: string;
  fromPort: NodePort;
  toNodeId: string;
}

export type NewWire = Omit<WireRecord, 'id' | keyof Timestamps>;

export interface WireRepository {
  /** At most one between the same way out and node. */
  createWire(wire: NewWire): Promise<WireRecord>;
  /** In the order they were made. */
  listWiresByWorkflow(workflowId: string): Promise<WireRecord[]>;
  /** `false` if there is no such wire. */
  deleteWire(id: string): Promise<boolean>;
}

/**
 * A workflow's columns, agents, nodes and wires, to make one whole. They
 * name each other by `ref`, since none has an id yet: a wire its nodes, and a
 * node's `config` its columns and agents.
 */
export interface WorkflowShape {
  columns: Array<Omit<NewColumn, 'workflowId'> & {ref: string}>;
  agents: Array<Omit<NewWorkflowAgent, 'workflowId'> & {ref: string}>;
  nodes: Array<Omit<NewWorkflowNode, 'workflowId'> & {ref: string}>;
  wires: Array<{from: string; port: NodePort; to: string}>;
}

export interface WorkflowRepository {
  createWorkflow(workflow: NewWorkflow): Promise<WorkflowRecord>;
  getWorkflow(id: string): Promise<WorkflowRecord | null>;
  /** In the order they were made. */
  listWorkflows(): Promise<WorkflowRecord[]>;
  /** `false` if there is no such workflow. */
  updateWorkflow(id: string, changes: WorkflowChanges): Promise<boolean>;
  /** Its columns, agents, nodes and wires go with it. */
  deleteWorkflow(id: string): Promise<boolean>;
  /**
   * A new workflow with copies of this one's columns, agents, nodes and
   * wires, in one step.
   */
  copyWorkflow(id: string, copy: NewWorkflow): Promise<WorkflowRecord>;
  /** How many projects' boards run on it. */
  countProjectsOn(id: string): Promise<number>;
  /**
   * Makes workflows of these shapes, in order, unless there is one already,
   * in one step. None are made if there was.
   */
  seedWorkflows(
    seeds: ReadonlyArray<{name: string; shape: WorkflowShape}>,
  ): Promise<WorkflowRecord[]>;
}

/** A piece of work on a project, planned before it's done: its dev plan. */
/** What kind of change a task is. */
export type TaskType = 'feat' | 'fix' | 'chore' | 'docs' | 'refactor' | 'test';

/**
 * A task on its way off the board. It is kept until its folder is gone, so
 * one cut short goes on when tukod starts again.
 */
export interface TaskCleaning {
  kind: 'archive' | 'delete';
  /** Why it couldn't be finished. `null` while it runs. */
  error: string | null;
}

export interface TaskRecord extends Timestamps {
  id: string;
  projectId: string;
  /** Its number in the project: 1, 2, 3, … With the project's key: TUK-12. */
  number: number;
  title: string;
  /** What it is for, and the main idea of how it is done. */
  overview: string;
  /** Each place it changes, in the order they are shown. */
  scope: ScopeRow[];
  /** What it doesn't do, though it could be expected to. */
  leftOut: string;
  /** What kind of change it is, as in its branch names: feat, fix, … */
  type: TaskType;
  /** When it was dropped. `null` while it isn't. */
  cancelledAt: Date | null;
  /**
   * Its folder: a copy of the repo made when the task was, on no branch,
   * where its agents work on it. `null` once it is gone.
   */
  worktreePath: string | null;
  /** When it was archived: off the board, its folder gone. `null` until it is. */
  archivedAt: Date | null;
  /** It is being archived or deleted. `null` while it isn't. */
  cleaning: TaskCleaning | null;
  /** The branch its folder was made from. `null` if not known. */
  fromBranch: string | null;
  /** The board column it is in. `null` while its project has no board. */
  columnId: string | null;
  /**
   * The named agent that was last told something about it, which answers a
   * comment that names none. `null` before any was.
   */
  lastAgentId: string | null;
  /**
   * How many times each node of the workflow sent for it since the person
   * last stepped in, by node. Past five, a loop is stopped.
   */
  sendCounts: Record<string, number>;
  /** What each of its agents stopped on before it was through: one each at most. */
  heldSends: HeldSend[];
  /** The env its folder has. `null` for Default, the project's own .env files. */
  envId: string | null;
  /** Who picked its env. `null` while nobody did. */
  envBy: PickedBy | null;
  /** The project's files it has a version of. Of the others it has Default. */
  filePicks: FilePick[];
}

/** How much could break by a change: only what is new, what works, or a lot. */
export type Impact = 'low' | 'medium' | 'high';

/** One place a task changes. */
export interface ScopeRow {
  /** Its own in the task, like 2 for S2. It stays as the row changes. */
  number: number;
  /** The app, package or repo it is in, by the name the project uses. */
  scope: string;
  /** The folder or file in it. */
  module: string;
  /** What will be different there, in a few words. */
  changes: string;
  impact: Impact;
  /** What could break, or what else there is to know. */
  notes: string;
}

export type NewTask = Pick<
  TaskRecord,
  'projectId' | 'title' | 'overview' | 'scope' | 'leftOut' | 'type'
> &
  Partial<
    Pick<
      TaskRecord,
      'fromBranch' | 'columnId' | 'envId' | 'envBy' | 'filePicks'
    >
  >;

/** Who picked an env, or a file's version, for a task. */
export type PickedBy =
  | {kind: 'person'}
  | {kind: 'chat'}
  | {kind: 'agent'; name: string};

/** Which version of one of the project's files a task has. */
export interface FilePick {
  fileId: string;
  versionId: string;
  by: PickedBy;
}

export type TaskChanges = Partial<
  Pick<
    TaskRecord,
    | 'title'
    | 'overview'
    | 'scope'
    | 'leftOut'
    | 'type'
    | 'cancelledAt'
    | 'worktreePath'
    | 'archivedAt'
    | 'cleaning'
    | 'columnId'
    | 'lastAgentId'
    | 'sendCounts'
    | 'heldSends'
    | 'envId'
    | 'envBy'
    | 'filePicks'
  >
>;

/** One task needs another done first. */
export interface TaskNeed {
  taskId: string;
  needsId: string;
}

export interface TaskRepository {
  /** Numbers it one past the project's highest, in one step. */
  createTask(task: NewTask): Promise<TaskRecord>;
  getTask(id: string): Promise<TaskRecord | null>;
  getTaskByNumber(
    projectId: string,
    number: number,
  ): Promise<TaskRecord | null>;
  /** By number, which is the order they were made in. */
  listTasksByProject(projectId: string): Promise<TaskRecord[]>;
  /** The tickets in the column, of every project on its workflow. */
  listTasksByColumn(columnId: string): Promise<TaskRecord[]>;
  /** `false` if there is no such task. */
  updateTask(id: string, changes: TaskChanges): Promise<boolean>;
  /** Its questions, milestones, goals, work items and code comments go with it. */
  deleteTask(id: string): Promise<boolean>;
  /** Everything the project's tasks need, each task's in the order given. */
  listNeedsByProject(projectId: string): Promise<TaskNeed[]>;
  /** What the task needs done first: they replace what it needed. */
  setNeeds(taskId: string, needsIds: readonly string[]): Promise<void>;
}

/** A choice offered with a question. */
export interface QuestionOption {
  label: string;
  /** What picking it means. */
  description: string | null;
}

/** Something about a task still to be decided, numbered Q1, Q2, … in it. */
export interface QuestionRecord extends Timestamps {
  id: string;
  taskId: string;
  number: number;
  text: string;
  /** Choices to pick from, if it offers any. */
  options: QuestionOption[];
  /** Whether several options can be picked at once, or only one. */
  multiple: boolean;
  /** Which options were picked, counting from 0. */
  chosenOptions: number[];
  /** The person's own words, with the options picked or instead of them. */
  customAnswer: string | null;
  /** When it was answered. `null` until it is. */
  answeredAt: Date | null;
  /** When the person skipped it for now, in the chat that asked. It is still open. */
  skippedAt: Date | null;
  /**
   * The answer the session that asked it heard last, in words: empty for one
   * it heard was skipped, `null` before it heard any.
   */
  toldAnswer: string | null;
  /**
   * The work item whose agent asked it, which it is linked to. `null` for one
   * asked any other way, or once that work item is gone.
   */
  workItemId: string | null;
  /**
   * The session that asked it, which hears its answer. `null` for one the
   * person added, or once that session is gone.
   */
  sessionId: string | null;
}

export type NewQuestion = Pick<
  QuestionRecord,
  'taskId' | 'text' | 'options' | 'multiple'
> &
  Partial<Pick<QuestionRecord, 'workItemId' | 'sessionId'>>;

export type QuestionChanges = Partial<
  Pick<
    QuestionRecord,
    | 'text'
    | 'options'
    | 'multiple'
    | 'chosenOptions'
    | 'customAnswer'
    | 'answeredAt'
    | 'skippedAt'
    | 'toldAnswer'
  >
>;

export interface QuestionRepository {
  /** Numbers it one past the task's highest, in one step. */
  createQuestion(question: NewQuestion): Promise<QuestionRecord>;
  getQuestion(id: string): Promise<QuestionRecord | null>;
  getQuestionByNumber(
    taskId: string,
    number: number,
  ): Promise<QuestionRecord | null>;
  /** By number. */
  listQuestionsByTask(taskId: string): Promise<QuestionRecord[]>;
  /** The questions the work item's agent asked, by number. */
  listQuestionsByWorkItem(workItemId: string): Promise<QuestionRecord[]>;
  /** The questions the session asked, on any task, in the order it asked. */
  listQuestionsBySession(sessionId: string): Promise<QuestionRecord[]>;
  updateQuestion(id: string, changes: QuestionChanges): Promise<boolean>;
  deleteQuestion(id: string): Promise<boolean>;
}

/** A step of a task where its work stops for review, numbered M1, M2, … */
export interface MilestoneRecord extends Timestamps {
  id: string;
  taskId: string;
  number: number;
  title: string;
  /** What it covers, in more words than its title. Empty when there is none. */
  description: string;
}

export type NewMilestone = Pick<
  MilestoneRecord,
  'taskId' | 'title' | 'description'
>;

export type MilestoneChanges = Partial<
  Pick<MilestoneRecord, 'title' | 'description'>
>;

export interface MilestoneRepository {
  /** Numbers it one past the task's highest, in one step. */
  createMilestone(milestone: NewMilestone): Promise<MilestoneRecord>;
  getMilestone(id: string): Promise<MilestoneRecord | null>;
  getMilestoneByNumber(
    taskId: string,
    number: number,
  ): Promise<MilestoneRecord | null>;
  /** By number. */
  listMilestonesByTask(taskId: string): Promise<MilestoneRecord[]>;
  updateMilestone(id: string, changes: MilestoneChanges): Promise<boolean>;
  /** Its work items stay, in no milestone. */
  deleteMilestone(id: string): Promise<boolean>;
}

/** A line of a diff, by its number in the file before (a removed line) or after. */
export interface DiffAnchor {
  side: 'old' | 'new';
  line: number;
}

/** The lines of a task's changes a comment is about, as they were when it was written. */
export interface CommentPlace {
  from: DiffAnchor;
  to: DiffAnchor;
  /** Their numbers in the file after, or before when all of them were removed. */
  numbers: {from: number; to: number};
  /** Each with its sign, as git prints it. */
  lines: string[];
}

/** What the person says about lines of a task's changes, numbered C1, C2, … */
export interface CodeCommentRecord extends Timestamps {
  id: string;
  taskId: string;
  number: number;
  /** The work item whose lines they are. `null` for none's, or once it is deleted. */
  workItemId: string | null;
  path: string;
  place: CommentPlace;
  text: string;
  /** When it was sent as a request for changes. `null` if it wasn't. */
  askedAt: Date | null;
  /** When an agent was through with it. `null` while it is open. */
  doneAt: Date | null;
  /** What the agent did about it, shortly. `null` while it is open. */
  outcome: string | null;
}

export type NewCodeComment = Pick<
  CodeCommentRecord,
  'taskId' | 'workItemId' | 'path' | 'place' | 'text'
>;

export type CodeCommentChanges = Partial<
  Pick<CodeCommentRecord, 'text' | 'askedAt' | 'doneAt' | 'outcome'>
>;

export interface CodeCommentRepository {
  /** Numbers it one past the task's highest, in one step. */
  createComment(comment: NewCodeComment): Promise<CodeCommentRecord>;
  getCommentByNumber(
    taskId: string,
    number: number,
  ): Promise<CodeCommentRecord | null>;
  /** By number. */
  listCommentsByTask(taskId: string): Promise<CodeCommentRecord[]>;
  updateComment(id: string, changes: CodeCommentChanges): Promise<boolean>;
  deleteComment(id: string): Promise<boolean>;
}

/** Something a task makes true, numbered G1, G2, … in it. */
export interface GoalRecord extends Timestamps {
  id: string;
  taskId: string;
  number: number;
  text: string;
  /** What it means, in more words than its text. Empty when there is none. */
  description: string;
}

export type NewGoal = Pick<GoalRecord, 'taskId' | 'text' | 'description'>;

export type GoalChanges = Partial<Pick<GoalRecord, 'text' | 'description'>>;

export interface GoalRepository {
  /** Numbers it one past the task's highest, in one step. */
  createGoal(goal: NewGoal): Promise<GoalRecord>;
  getGoal(id: string): Promise<GoalRecord | null>;
  getGoalByNumber(taskId: string, number: number): Promise<GoalRecord | null>;
  /** By number. */
  listGoalsByTask(taskId: string): Promise<GoalRecord[]>;
  updateGoal(id: string, changes: GoalChanges): Promise<boolean>;
  /** Also takes it off the work items that served it. */
  deleteGoal(id: string): Promise<boolean>;
}

/** Whether a work item is still to be done, being done now, or done. */
export type WorkItemStatus = 'todo' | 'active' | 'done';

/** One step of a task's work, numbered W1, W2, … in it, in the order it's done. */
export interface WorkItemRecord extends Timestamps {
  id: string;
  taskId: string;
  number: number;
  title: string;
  description: string;
  /** At most one of a task's is active at a time. */
  status: WorkItemStatus;
  /** What the person asked to change, once it was done. `null` for nothing. */
  request: string | null;
  milestoneId: string | null;
  /** The task's goals it serves. */
  goalIds: string[];
  /** The project's labels it is about, in the order given. */
  labelIds: string[];
  /** What its agent said it did, for the work items after it. */
  outcome: string | null;
}

/**
 * Why an agent stopped before it was through: the person stopped it, or told
 * it to stop or wait; its turn failed; a loop went round too often on its
 * own; its question was taken back with no answer; or it waits for one.
 */
export type HeldReason =
  | 'stopped'
  | 'told'
  | 'failed'
  | 'loop'
  | 'unanswered'
  | 'waits';

/** What an agent was told that didn't come through, and why. */
export interface HeldSend {
  /** The workflow's node that sent it. `null` when none did, like a comment. */
  nodeId: string | null;
  agentId: string;
  text: string;
  /** Pictures it sends with the text, in base64. */
  images?: Array<{
    mimeType: string;
    data: string;
    name?: string | undefined;
  }>;
  /** Files it sends with the text, by where they are. */
  files?: Array<{name: string; path: string; size: number}>;
  /** The workflow's event that led to it, like `comment_added`. */
  event?: string;
  /** `waits` goes on by itself once the task's questions are answered; the rest once the person says. */
  why: HeldReason;
  /** What went wrong, or what it said it waits for. */
  message?: string;
  /** When it was held. */
  at: string;
}

export type NewWorkItem = Pick<
  WorkItemRecord,
  'taskId' | 'title' | 'description' | 'milestoneId' | 'goalIds' | 'labelIds'
>;

export type WorkItemChanges = Partial<
  Omit<NewWorkItem, 'taskId'> &
    Pick<WorkItemRecord, 'outcome' | 'status' | 'request'>
>;

/** Whether a test case passed when last checked. */
export type TestStatus = 'untested' | 'passed' | 'failed';

/** Something a work item must do, checked by a test: T1, T2, … in it. */
export interface TestCaseRecord extends Timestamps {
  id: string;
  workItemId: string;
  number: number;
  /** What is checked, like "Saving a fact with a used key". */
  text: string;
  /** What should happen, like "The fact is replaced in its place". */
  expected: string;
  status: TestStatus;
  /** What the last check said about it. */
  note: string | null;
}

export type NewTestCase = Pick<
  TestCaseRecord,
  'workItemId' | 'text' | 'expected'
>;

export type TestCaseChanges = Partial<
  Pick<TestCaseRecord, 'text' | 'expected' | 'status' | 'note'>
>;

export interface TestCaseRepository {
  /** Numbers it one past the work item's highest, in one step. */
  createTestCase(testCase: NewTestCase): Promise<TestCaseRecord>;
  getTestCaseByNumber(
    workItemId: string,
    number: number,
  ): Promise<TestCaseRecord | null>;
  /** By number. */
  listTestCasesByWorkItem(workItemId: string): Promise<TestCaseRecord[]>;
  updateTestCase(id: string, changes: TestCaseChanges): Promise<boolean>;
  deleteTestCase(id: string): Promise<boolean>;
}

/** One of a task's work items has the label. */
export interface TaskLabel {
  taskId: string;
  labelId: string;
}

export interface WorkItemRepository {
  /** Numbers it one past the task's highest, with its links, in one step. */
  createWorkItem(item: NewWorkItem): Promise<WorkItemRecord>;
  getWorkItem(id: string): Promise<WorkItemRecord | null>;
  getWorkItemByNumber(
    taskId: string,
    number: number,
  ): Promise<WorkItemRecord | null>;
  /** By number. */
  listWorkItemsByTask(taskId: string): Promise<WorkItemRecord[]>;
  /** The labels each of the project's tasks has on any of its work items, each once. */
  listTaskLabelsByProject(projectId: string): Promise<TaskLabel[]>;
  /** Links given are replaced whole. `false` if there is no such work item. */
  updateWorkItem(id: string, changes: WorkItemChanges): Promise<boolean>;
  deleteWorkItem(id: string): Promise<boolean>;
}

/**
 * A conversation with an agent, kept across restarts: one of a project's
 * chats, or a session of one of a task's named agents.
 */
export interface SessionRecord extends Timestamps {
  id: string;
  /** The project it belongs to. `null` for a chat with no project. */
  projectId: string | null;
  /** The task it belongs to. `null` for one of the project's chats. */
  taskId: string | null;
  /**
   * Whether it is its task's story: where the board logs what happens to the
   * ticket, and no agent works.
   */
  story: boolean;
  /** The named agent it is a session of. `null` for a chat or a story. */
  agentId: string | null;
  /** The agent profile, like `claude-code`. */
  agent: string;
  /** The agent's own id for it, to resume it. `null` until it first starts. */
  agentSessionId: string | null;
  /**
   * When the workflow cleared it: from then on it is no longer its agent's
   * session, and the agent starts a new one. `null` while it isn't.
   */
  clearedAt: Date | null;
  /**
   * What its agent was last told of the project's rules and its ticket, line
   * by line, so the next message can say what changed. `null` before it was
   * told anything.
   */
  told: Record<string, string> | null;
  /** A chat's own mode. `null` takes its coding agent's default. */
  mode: string | null;
  /** A chat's own model. `null` takes its coding agent's default. */
  model: string | null;
  /** A chat's own effort. `null` takes its coding agent's default. */
  effort: string | null;
  /** A chat's own auto-compact. `null` takes its coding agent's default. */
  autoCompact: AutoCompact | null;
}

/**
 * When an agent compacts its conversation on its own: never; where it's
 * tuned to for its model; or once it holds this many tokens.
 */
export type AutoCompact = 'off' | 'auto' | number;

/** The colours tukod draws in. */
export type Theme = 'dark' | 'wove';

/** Every text size, a pixel smaller, as it is, or a pixel larger. */
export type TextSize = 'small' | 'normal' | 'large';

export type CodeWeight = 'regular' | 'medium' | 'bold';

/** What code is drawn in. */
export interface CodeFont {
  /** The font's name, like `Iosevka`. */
  family: string;
  /** In pixels. */
  size: number;
  weight: CodeWeight;
}

/** tukod's own settings, for every project. `null` is one never set. */
export interface AppSettingsRecord {
  theme: Theme | null;
  textSize: TextSize | null;
  codeFont: CodeFont | null;
  /** What diffs are drawn in; `null` is the same as other code. */
  diffFont: CodeFont | null;
  /** `null` goes by the system's. */
  reduceMotion: boolean | null;
  /** Where new tasks' folders go; `null` is tukod's own folder. */
  worktreeRoot: string | null;
}

export type AppSettingsChanges = Partial<AppSettingsRecord>;

export interface AppSettingsRepository {
  /** Every one `null` while none was ever set. */
  getSettings(): Promise<AppSettingsRecord>;
  /** Sets what is given, leaving the rest as it was. */
  setSettings(changes: AppSettingsChanges): Promise<void>;
}

/**
 * What a coding agent does unless a chat or a named agent says otherwise,
 * and whether tukod saw it signed out.
 */
export interface CodingAgentDefaults {
  /** The coding agent, like `claude-code`. */
  agent: string;
  mode: string | null;
  model: string | null;
  effort: string | null;
  autoCompact: AutoCompact | null;
  /** It was logged out of from tukod, or refused a turn for want of a login, and nothing said otherwise since. */
  signedOut: boolean;
  updatedAt: Date;
}

export type CodingAgentChanges = Partial<
  Omit<CodingAgentDefaults, 'agent' | 'updatedAt'>
>;

export interface CodingAgentRepository {
  /** `null` while none were ever set for it. */
  getDefaults(agent: string): Promise<CodingAgentDefaults | null>;
  /** By the coding agent's id. */
  listDefaults(): Promise<CodingAgentDefaults[]>;
  /** Sets what is given, leaving the rest as it was. */
  setDefaults(agent: string, changes: CodingAgentChanges): Promise<void>;
}

export type NewSession = Pick<SessionRecord, 'projectId' | 'agent'> &
  Partial<
    Pick<
      SessionRecord,
      | 'taskId'
      | 'story'
      | 'agentId'
      | 'mode'
      | 'model'
      | 'effort'
      | 'autoCompact'
    >
  >;

export type SessionChanges = Partial<
  Pick<
    SessionRecord,
    | 'agentSessionId'
    | 'clearedAt'
    | 'told'
    | 'agent'
    | 'mode'
    | 'model'
    | 'effort'
    | 'autoCompact'
  >
>;

export interface SessionRepository {
  createSession(session: NewSession): Promise<SessionRecord>;
  getSession(id: string): Promise<SessionRecord | null>;
  /**
   * The project's chats, not its tasks' sessions, in the order they were
   * made; with `null`, the chats with no project.
   */
  listSessionsByProject(projectId: string | null): Promise<SessionRecord[]>;
  /** The task's sessions, in the order they were made. */
  listSessionsByTask(taskId: string): Promise<SessionRecord[]>;
  /** The named agent's session for the task. `null` if it has none yet. */
  findAgentSession(
    agentId: string,
    taskId: string,
  ): Promise<SessionRecord | null>;
  /** `false` if there is no such session. */
  updateSession(id: string, changes: SessionChanges): Promise<boolean>;
  /**
   * Deletes the session and its log; questions it asked stay, no longer
   * tied to it. `false` if there is no such session.
   */
  deleteSession(id: string): Promise<boolean>;
}

/** One entry in a session's log. It never changes once saved. */
export interface SessionEventRecord {
  id: string;
  sessionId: string;
  /** Its place in the session's log: 1, 2, 3, … */
  seq: number;
  /** When it happened, which the caller knows best. */
  createdAt: Date;
  type: string;
  data: unknown;
  /**
   * The work item its turn was for. `null` for a chat's, or one that was for
   * no work item.
   */
  workItemId: string | null;
}

export type NewSessionEvent = Omit<
  SessionEventRecord,
  'id' | 'seq' | 'workItemId'
> &
  Partial<Pick<SessionEventRecord, 'workItemId'>>;

export interface SessionEventRepository {
  /** Adds the event at the end of its session's log. */
  createEvent(event: NewSessionEvent): Promise<SessionEventRecord>;
  /** The log in order: all of it, or only the events after `afterSeq`. */
  listEventsBySession(
    sessionId: string,
    afterSeq?: number,
  ): Promise<SessionEventRecord[]>;
  /**
   * Every event for the work item, from all the sessions that worked on it,
   * in the order they happened.
   */
  listEventsByWorkItem(workItemId: string): Promise<SessionEventRecord[]>;
  /** Every event of the task's sessions, in the order they happened. */
  listEventsByTask(taskId: string): Promise<SessionEventRecord[]>;
  /**
   * The session's latest event of one of these types, by its place in the
   * log, read without the rest of it. `null` if it has none.
   */
  getLatestEvent(
    sessionId: string,
    types: readonly string[],
  ): Promise<SessionEventRecord | null>;
  /** The session's first event of one of these types, by its place in the log. */
  getFirstEvent(
    sessionId: string,
    types: readonly string[],
  ): Promise<SessionEventRecord | null>;
}

/** What can be found. What was said on a task is its activity; the rest is a chat's. */
export type SearchKind =
  | 'task'
  | 'question'
  | 'goal'
  | 'milestone'
  | 'work_item'
  | 'test_case'
  | 'activity'
  | 'project'
  | 'chat'
  | 'fact'
  | 'label'
  | 'env'
  | 'file'
  | 'workflow'
  | 'agent';

/** Something a search found, with where it is. What it isn't in is `null`. */
export interface SearchHit {
  kind: SearchKind;
  /** Its own id: a task's, or a session event's for something said. */
  id: string;
  /** What it is called, or asks. Empty for something said. */
  title: string;
  /** The words around what was found, when that isn't in its title. */
  passage: string | null;
  /** The project it is in, or is. */
  project: {id: string; key: string; name: string} | null;
  /** The task it is in, or is. */
  task: {
    id: string;
    number: number;
    title: string;
    column: {name: string; color: ColumnColor} | null;
  } | null;
  /** Its own number in its task, or a test case's in its work item. */
  number: number | null;
  /** The work item a test case is of. */
  workItemNumber: number | null;
  /** How a question, a work item or a test case stands. */
  status: 'open' | 'answered' | 'skipped' | WorkItemStatus | TestStatus | null;
  /** The workflow it is in, or is. */
  workflow: {id: string; name: string} | null;
  /** The session something was said in. */
  sessionId: string | null;
  /** The coding agent that said it, or that a named agent runs. */
  agent: string | null;
  /** When it was said. */
  at: Date | null;
}

/**
 * Finds what is saved by its words. Never what may be secret, like an env's or
 * a file's text, nor what agents thought or ran.
 */
export interface SearchRepository {
  /**
   * What has every one of the words, each the start of a word, whatever its
   * case and accents; and the tasks they name by number, like `TUK-14`. At
   * most `each` of a kind, by kind: a task named first, then those with it in
   * their title, those of the project given before others, the best first.
   */
  search(
    words: string,
    options: {projectId: string | null; each: number},
  ): Promise<SearchHit[]>;
  /**
   * The questions that wait for an answer, on tasks neither cancelled nor
   * archived: those of the project given first, then the newest.
   */
  listWaiting(options: {
    projectId: string | null;
    limit: number;
  }): Promise<SearchHit[]>;
  /** What has these ids, in their order, without those that are gone. */
  listHits(ids: readonly string[]): Promise<SearchHit[]>;
}

export interface Database {
  readonly projects: ProjectRepository;
  readonly counters: CounterRepository;
  readonly facts: FactRepository;
  readonly labels: LabelRepository;
  readonly envs: EnvRepository;
  readonly projectFiles: ProjectFileRepository;
  readonly fileVersions: FileVersionRepository;
  readonly workflows: WorkflowRepository;
  readonly columns: ColumnRepository;
  readonly workflowAgents: WorkflowAgentRepository;
  readonly workflowNodes: WorkflowNodeRepository;
  readonly wires: WireRepository;
  readonly tasks: TaskRepository;
  readonly questions: QuestionRepository;
  readonly milestones: MilestoneRepository;
  readonly codeComments: CodeCommentRepository;
  readonly goals: GoalRepository;
  readonly workItems: WorkItemRepository;
  readonly testCases: TestCaseRepository;
  readonly sessions: SessionRepository;
  readonly sessionEvents: SessionEventRepository;
  readonly codingAgents: CodingAgentRepository;
  readonly appSettings: AppSettingsRepository;
  readonly search: SearchRepository;
  close(): Promise<void>;
}

/** Which database to open. More kinds come with more adapters. */
export type DatabaseConfig = {kind: 'sqlite'; path: string};
