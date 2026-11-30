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
}

/** A new project. With no folders given, it has none. */
export type NewProject = Pick<
  ProjectRecord,
  'name' | 'key' | 'path' | 'baseBranch'
> &
  Partial<Pick<ProjectRecord, 'folders'>>;

export type ProjectChanges = Partial<Pick<ProjectRecord, 'name' | 'folders'>>;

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
   * Everything of the project goes with it: facts, tags, columns, tasks and
   * sessions. `false` if there is no such project.
   */
  deleteProject(id: string): Promise<boolean>;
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
  /** The project's tags it is about, in the order given. None means all of it. */
  tagIds: string[];
  /** Its place in the project's list: 1, 2, 3, … */
  position: number;
}

export type NewFact = Pick<
  FactRecord,
  'projectId' | 'key' | 'label' | 'value' | 'tagIds'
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

export interface TagRecord extends Timestamps {
  id: string;
  projectId: string;
  /** Unique within the project. */
  name: string;
}

export type NewTag = Pick<TagRecord, 'projectId' | 'name'>;

export type TagChanges = Pick<TagRecord, 'name'>;

export interface TagRepository {
  createTag(tag: NewTag): Promise<TagRecord>;
  getTag(id: string): Promise<TagRecord | null>;
  getTagByName(projectId: string, name: string): Promise<TagRecord | null>;
  /** By name, ignoring case. */
  listTagsByProject(projectId: string): Promise<TagRecord[]>;
  /** `false` if there is no such tag. */
  updateTag(id: string, changes: TagChanges): Promise<boolean>;
  /** Also takes the tag off every fact and work item. `false` if there is no such tag. */
  deleteTag(id: string): Promise<boolean>;
}

/**
 * A ready-made step tukod runs at a point of a workflow, for the work item
 * moving. An action does its one job and fails with the reason when it
 * can't; setting a workflow up so they make sense is the workflow's job.
 * Git is the agents' business, not tukod's. Text in an action can use
 * fill-ins, like `{task.key}`.
 */
export type WorkflowAction =
  /** Approves the work item. */
  | {type: 'approve'}
  /** Gives the work item's agent this prompt. */
  | {type: 'send_prompt'; text: string}
  // Gates: each says yes or no, and a no is the failure.
  /** Runs the command in the task's worktree; exit code 0 passes. `null` runs nothing, and passes. */
  | {type: 'run_check'; command: string | null}
  /** Passes when every one of the work item's test cases is marked passed. */
  | {type: 'test_cases_passed'}
  /** Passes when every question the work item's agent asked is answered. */
  | {type: 'questions_answered'};

/**
 * Which session a column's agent works in: the work item's own, one the
 * column keeps for the work item, or a new one each time it comes in.
 */
export type ColumnSession = 'item' | 'column' | 'each_time';

/** Who works a column: an agent, with its prompt, or the person. */
export type ColumnKind = 'agent' | 'manual';

/** What a column means for its work items: not started, started, or done. */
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
 * What moves a work item along a transition: the person, its agent saying
 * it's done, or tukod, as soon as the work item arrives in the column.
 */
export type TransitionTrigger = 'manual' | 'agent_finished' | 'auto';

/**
 * Columns and the transitions between them. A saved workflow is a template
 * to start boards from; a task's board is its own copy of one.
 */
export interface WorkflowRecord extends Timestamps {
  id: string;
  name: string;
  /** The task whose board it is. `null` for a saved workflow. */
  taskId: string | null;
}

export type NewWorkflow = Pick<WorkflowRecord, 'name' | 'taskId'>;

export type WorkflowChanges = Pick<WorkflowRecord, 'name'>;

/** A place a work item can be in: one column of a workflow. */
export interface ColumnRecord extends Timestamps {
  id: string;
  workflowId: string;
  name: string;
  /** Its place on the board, left to right: 1, 2, 3, … */
  position: number;
  /** Where it sits on the canvas. */
  x: number;
  y: number;
  kind: ColumnKind;
  category: ColumnCategory;
  /** How it shows: on the board, in the workflow editor, and on its work items. */
  color: ColumnColor;
  /** The job its agent does while a work item is in it. */
  prompt: string;
  /** Whether its agent may edit code and run commands, or only read. */
  canEdit: boolean;
  /** Which session its agent works in. */
  session: ColumnSession;
  /** Run when a work item arrives. */
  onEnter: WorkflowAction[];
  /** Run when a work item leaves. */
  onLeave: WorkflowAction[];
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
  /** Its transitions go with it. It can't go while work items are in it. */
  deleteColumn(id: string): Promise<boolean>;
}

/** A way from one column to another, one way only. */
export interface TransitionRecord extends Timestamps {
  id: string;
  workflowId: string;
  fromColumnId: string;
  toColumnId: string;
  name: string;
  trigger: TransitionTrigger;
  /** What the agent is told when a work item moves along it. */
  prompt: string;
  /** What to ask the person on the move. `null` asks nothing. */
  formLabel: string | null;
  /** Run before the move. A failing check stops it. */
  before: WorkflowAction[];
  /** Run after the move. */
  after: WorkflowAction[];
}

export type NewTransition = Omit<TransitionRecord, 'id' | keyof Timestamps>;

export type TransitionChanges = Partial<
  Omit<NewTransition, 'workflowId' | 'fromColumnId' | 'toColumnId'>
>;

export interface TransitionRepository {
  /** At most one from a column to another, each way. */
  createTransition(transition: NewTransition): Promise<TransitionRecord>;
  getTransition(id: string): Promise<TransitionRecord | null>;
  /** In the order they were made, even within one moment. */
  listTransitionsByWorkflow(workflowId: string): Promise<TransitionRecord[]>;
  /** `false` if there is no such transition. */
  updateTransition(id: string, changes: TransitionChanges): Promise<boolean>;
  deleteTransition(id: string): Promise<boolean>;
}

/**
 * A workflow's columns and transitions, to make one whole. Transitions name
 * their columns by `ref`, since the columns have no ids yet.
 */
export interface WorkflowShape {
  columns: Array<Omit<NewColumn, 'workflowId'> & {ref: string}>;
  transitions: Array<
    Omit<NewTransition, 'workflowId' | 'fromColumnId' | 'toColumnId'> & {
      from: string;
      to: string;
    }
  >;
}

export interface WorkflowRepository {
  createWorkflow(workflow: NewWorkflow): Promise<WorkflowRecord>;
  getWorkflow(id: string): Promise<WorkflowRecord | null>;
  /** The task's board. */
  getWorkflowByTask(taskId: string): Promise<WorkflowRecord | null>;
  /** The saved workflows, not tasks' boards, in the order they were made. */
  listWorkflows(): Promise<WorkflowRecord[]>;
  /** `false` if there is no such workflow. */
  updateWorkflow(id: string, changes: WorkflowChanges): Promise<boolean>;
  /** Its columns and transitions go with it. */
  deleteWorkflow(id: string): Promise<boolean>;
  /** A new workflow with copies of this one's columns and transitions, in one step. */
  copyWorkflow(id: string, copy: NewWorkflow): Promise<WorkflowRecord>;
  /**
   * Makes a saved workflow of this shape, unless there are saved ones
   * already, in one step. `null` if there were.
   */
  seedWorkflow(
    name: string,
    shape: WorkflowShape,
  ): Promise<WorkflowRecord | null>;
}

/** A piece of work on a project, planned before it's done: its dev plan. */
/** What kind of change a task is. */
export type TaskType = 'feat' | 'fix' | 'chore' | 'docs' | 'refactor' | 'test';

export interface TaskRecord extends Timestamps {
  id: string;
  projectId: string;
  /** Its number in the project: 1, 2, 3, … With the project's key: TUK-12. */
  number: number;
  title: string;
  /** What is true once it's done. */
  goal: string;
  /** What it covers, and what it leaves out. */
  scope: string;
  /** What kind of change it is, as in its branch names: feat, fix, … */
  type: TaskType;
  /** When it was dropped. `null` while it isn't. */
  cancelledAt: Date | null;
  /**
   * Its worktree, where its work items' agents work: a copy of the repo made
   * when the task was, until it is merged. `null` once it is gone.
   */
  worktreePath: string | null;
}

export type NewTask = Pick<
  TaskRecord,
  'projectId' | 'title' | 'goal' | 'scope' | 'type'
>;

export type TaskChanges = Partial<
  Pick<
    TaskRecord,
    'title' | 'goal' | 'scope' | 'type' | 'cancelledAt' | 'worktreePath'
  >
>;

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
  /** `false` if there is no such task. */
  updateTask(id: string, changes: TaskChanges): Promise<boolean>;
  /** Its questions, milestones, goals and work items go with it. */
  deleteTask(id: string): Promise<boolean>;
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

/** One step of a task's work, numbered W1, W2, … in it, in the order it's done. */
export interface WorkItemRecord extends Timestamps {
  id: string;
  taskId: string;
  number: number;
  title: string;
  description: string;
  /** The board column it is in. `null` while the board has none. */
  columnId: string | null;
  milestoneId: string | null;
  /** The task's goals it serves. */
  goalIds: string[];
  /** The project's tags it is about, in the order given. */
  tagIds: string[];
  /** When it was approved. `null` until it is. */
  approvedAt: Date | null;
  /** What its agent said it did, for the work items after it. */
  outcome: string | null;
  /**
   * The transition it is to move along once its agent's turn ends, after it
   * said it was done and its checks passed. Kept, so a restart still moves
   * it.
   */
  pendingTransitionId: string | null;
}

export type NewWorkItem = Pick<
  WorkItemRecord,
  | 'taskId'
  | 'title'
  | 'description'
  | 'columnId'
  | 'milestoneId'
  | 'goalIds'
  | 'tagIds'
>;

export type WorkItemChanges = Partial<
  Omit<NewWorkItem, 'taskId'> &
    Pick<WorkItemRecord, 'approvedAt' | 'outcome' | 'pendingTransitionId'>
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
  /** Every work item waiting to move along a transition, in the order they were made. */
  listWorkItemsWithPendingMoves(): Promise<WorkItemRecord[]>;
  /** Links given are replaced whole. `false` if there is no such work item. */
  updateWorkItem(id: string, changes: WorkItemChanges): Promise<boolean>;
  deleteWorkItem(id: string): Promise<boolean>;
}

/** A conversation with an agent, kept across restarts. */
export interface SessionRecord extends Timestamps {
  id: string;
  projectId: string;
  /** The work item it works on. `null` for one of the project's chats. */
  workItemId: string | null;
  /**
   * The column it belongs to, for a work item's session a column keeps or
   * starts. `null` for the work item's own session.
   */
  columnId: string | null;
  /** The agent profile, like `claude-code`. */
  agent: string;
  /** The agent's own id for it, to resume it. `null` until it first starts. */
  agentSessionId: string | null;
}

export type NewSession = Pick<
  SessionRecord,
  'projectId' | 'workItemId' | 'agent'
> &
  Partial<Pick<SessionRecord, 'columnId'>>;

export type SessionChanges = Pick<SessionRecord, 'agentSessionId'>;

export interface SessionRepository {
  createSession(session: NewSession): Promise<SessionRecord>;
  getSession(id: string): Promise<SessionRecord | null>;
  /** The project's chats, not its work items' sessions, in the order they were made. */
  listSessionsByProject(projectId: string): Promise<SessionRecord[]>;
  /** The work item's sessions, in the order they were made. */
  listSessionsByWorkItem(workItemId: string): Promise<SessionRecord[]>;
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
}

export type NewSessionEvent = Omit<SessionEventRecord, 'id' | 'seq'>;

export interface SessionEventRepository {
  /** Adds the event at the end of its session's log. */
  createEvent(event: NewSessionEvent): Promise<SessionEventRecord>;
  /** The log in order: all of it, or only the events after `afterSeq`. */
  listEventsBySession(
    sessionId: string,
    afterSeq?: number,
  ): Promise<SessionEventRecord[]>;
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

export interface Database {
  readonly projects: ProjectRepository;
  readonly counters: CounterRepository;
  readonly facts: FactRepository;
  readonly tags: TagRepository;
  readonly workflows: WorkflowRepository;
  readonly columns: ColumnRepository;
  readonly transitions: TransitionRepository;
  readonly tasks: TaskRepository;
  readonly questions: QuestionRepository;
  readonly milestones: MilestoneRepository;
  readonly goals: GoalRepository;
  readonly workItems: WorkItemRepository;
  readonly testCases: TestCaseRepository;
  readonly sessions: SessionRepository;
  readonly sessionEvents: SessionEventRepository;
  close(): Promise<void>;
}

/** Which database to open. More kinds come with more adapters. */
export type DatabaseConfig = {kind: 'sqlite'; path: string};
