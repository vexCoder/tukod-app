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
  /** The repo's top folder. No two projects share one. */
  path: string;
  /** The branch tickets start from, like `dev`. */
  baseBranch: string;
}

export type NewProject = Pick<
  ProjectRecord,
  'name' | 'key' | 'path' | 'baseBranch'
>;

export type ProjectChanges = Pick<ProjectRecord, 'name'>;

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

/** A column of a project's board. Every task's work items use the same ones. */
export interface ColumnRecord extends Timestamps {
  id: string;
  projectId: string;
  name: string;
  /** Its place on the board, left to right: 1, 2, 3, … */
  position: number;
}

export interface ColumnRepository {
  /** Adds the columns at the right end of the project's board, in order. */
  createColumns(projectId: string, names: string[]): Promise<ColumnRecord[]>;
  getColumn(id: string): Promise<ColumnRecord | null>;
  /** Left to right. */
  listColumnsByProject(projectId: string): Promise<ColumnRecord[]>;
}

/** A piece of work on a project, planned before it's done: its dev plan. */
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
  /** When it was dropped. `null` while it isn't. */
  cancelledAt: Date | null;
}

export type NewTask = Pick<
  TaskRecord,
  'projectId' | 'title' | 'goal' | 'scope'
>;

export type TaskChanges = Partial<
  Pick<TaskRecord, 'title' | 'goal' | 'scope' | 'cancelledAt'>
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
}

export type NewQuestion = Pick<
  QuestionRecord,
  'taskId' | 'text' | 'options' | 'multiple'
>;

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
  updateQuestion(id: string, changes: QuestionChanges): Promise<boolean>;
  /** Also takes it off the work items it held up. */
  deleteQuestion(id: string): Promise<boolean>;
}

/** A step of a task where its work stops for review, numbered M1, M2, … */
export interface MilestoneRecord extends Timestamps {
  id: string;
  taskId: string;
  number: number;
  title: string;
}

export type NewMilestone = Pick<MilestoneRecord, 'taskId' | 'title'>;

export type MilestoneChanges = Pick<MilestoneRecord, 'title'>;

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
}

export type NewGoal = Pick<GoalRecord, 'taskId' | 'text'>;

export type GoalChanges = Pick<GoalRecord, 'text'>;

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
  /** The task's questions it waits on. */
  questionIds: string[];
  /** The project's tags it is about, in the order given. */
  tagIds: string[];
  /** When it was approved. `null` until it is. */
  approvedAt: Date | null;
}

export type NewWorkItem = Pick<
  WorkItemRecord,
  | 'taskId'
  | 'title'
  | 'description'
  | 'columnId'
  | 'milestoneId'
  | 'goalIds'
  | 'questionIds'
  | 'tagIds'
>;

export type WorkItemChanges = Partial<
  Omit<NewWorkItem, 'taskId'> & Pick<WorkItemRecord, 'approvedAt'>
>;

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
  /** Links given are replaced whole. `false` if there is no such work item. */
  updateWorkItem(id: string, changes: WorkItemChanges): Promise<boolean>;
  deleteWorkItem(id: string): Promise<boolean>;
}

/** A conversation with an agent, kept across restarts. */
export interface SessionRecord extends Timestamps {
  id: string;
  projectId: string;
  /** The agent profile, like `claude-code`. */
  agent: string;
  /** The agent's own id for it, to resume it. `null` until it first starts. */
  agentSessionId: string | null;
}

export type NewSession = Pick<SessionRecord, 'projectId' | 'agent'>;

export type SessionChanges = Pick<SessionRecord, 'agentSessionId'>;

export interface SessionRepository {
  createSession(session: NewSession): Promise<SessionRecord>;
  getSession(id: string): Promise<SessionRecord | null>;
  /** The project's own session. `null` if it has none yet. */
  getSessionByProject(projectId: string): Promise<SessionRecord | null>;
  /** `false` if there is no such session. */
  updateSession(id: string, changes: SessionChanges): Promise<boolean>;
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
}

export interface Database {
  readonly projects: ProjectRepository;
  readonly facts: FactRepository;
  readonly tags: TagRepository;
  readonly columns: ColumnRepository;
  readonly tasks: TaskRepository;
  readonly questions: QuestionRepository;
  readonly milestones: MilestoneRepository;
  readonly goals: GoalRepository;
  readonly workItems: WorkItemRepository;
  readonly sessions: SessionRepository;
  readonly sessionEvents: SessionEventRepository;
  close(): Promise<void>;
}

/** Which database to open. More kinds come with more adapters. */
export type DatabaseConfig = {kind: 'sqlite'; path: string};
