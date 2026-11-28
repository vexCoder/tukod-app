// The contract every database adapter implements. Nothing in this file knows
// which database is behind it. Ids are strings the adapter generates, so any
// engine can store them.

/** One thing worth knowing about a project, like its language or a command. */
export interface Fact {
  /** Unique within the project. Its first part, before any dot, is the section. */
  key: string;
  /** What's shown, like `Language` or a folder's path. */
  label: string;
  value: string;
  /** Tags of the project. A fact with none applies to everything. */
  tagIds: string[];
}

export interface ProjectRecord {
  id: string;
  name: string;
  /** The repo's top folder. No two projects share one. */
  path: string;
  /** The branch tickets start from, like `dev`. */
  baseBranch: string;
  /** In the order they were put in. */
  facts: Fact[];
  createdAt: Date;
}

/** A new project starts with no facts. */
export type NewProject = Omit<ProjectRecord, 'id' | 'facts'>;

export type ProjectChanges = Partial<Pick<ProjectRecord, 'name' | 'facts'>>;

export interface ProjectRepository {
  createProject(project: NewProject): Promise<ProjectRecord>;
  getProject(id: string): Promise<ProjectRecord | null>;
  getProjectByPath(path: string): Promise<ProjectRecord | null>;
  /** By name, ignoring case. */
  listProjects(): Promise<ProjectRecord[]>;
  /** `false` if there is no such project. */
  updateProject(id: string, changes: ProjectChanges): Promise<boolean>;
  /**
   * Replaces the project's facts with what `change` makes of them, reading and
   * writing in one step, so two changes at once both land.
   * `false` if there is no such project.
   */
  updateFacts(id: string, change: (facts: Fact[]) => Fact[]): Promise<boolean>;
  /** Its rules and tags go with it. `false` if there is no such project. */
  deleteProject(id: string): Promise<boolean>;
}

export interface RuleRecord {
  id: string;
  projectId: string;
  text: string;
  /** Why the rule exists. */
  why: string;
  /** Its place in the project's list: 1, 2, 3, … */
  position: number;
}

export type NewRule = Pick<RuleRecord, 'projectId' | 'text' | 'why'>;

export type RuleChanges = Partial<Pick<RuleRecord, 'text' | 'why'>>;

export interface RuleRepository {
  /** Adds the rule at the end of its project's list. */
  createRule(rule: NewRule): Promise<RuleRecord>;
  getRule(id: string): Promise<RuleRecord | null>;
  /** In their order. */
  listRulesByProject(projectId: string): Promise<RuleRecord[]>;
  /** `false` if there is no such rule. */
  updateRule(id: string, changes: RuleChanges): Promise<boolean>;
  /** `false` if there is no such rule. */
  deleteRule(id: string): Promise<boolean>;
}

export interface TagRecord {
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
  /**
   * Also takes the tag off every fact of its project, in the same step.
   * `false` if there is no such tag.
   */
  deleteTag(id: string): Promise<boolean>;
}

export interface Database {
  readonly projects: ProjectRepository;
  readonly rules: RuleRepository;
  readonly tags: TagRepository;
  close(): Promise<void>;
}

/** Which database to open. More kinds come with more adapters. */
export type DatabaseConfig = {kind: 'sqlite'; path: string};
