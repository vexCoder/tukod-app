// The contract every database adapter implements. Nothing in this file knows
// which database is behind it. Ids are strings the adapter generates, so any
// engine can store them.

export interface ProjectRecord {
  id: string;
  name: string;
  /** The repo's top folder. No two projects share one. */
  path: string;
  /** The branch tickets start from, like `dev`. */
  baseBranch: string;
  createdAt: Date;
}

export type NewProject = Omit<ProjectRecord, 'id'>;

export type ProjectChanges = Pick<ProjectRecord, 'name'>;

export interface ProjectRepository {
  createProject(project: NewProject): Promise<ProjectRecord>;
  getProject(id: string): Promise<ProjectRecord | null>;
  getProjectByPath(path: string): Promise<ProjectRecord | null>;
  /** By name, ignoring case. */
  listProjects(): Promise<ProjectRecord[]>;
  /** `false` if there is no such project. */
  updateProject(id: string, changes: ProjectChanges): Promise<boolean>;
  /** Its facts, tags and sessions go with it. `false` if there is no such project. */
  deleteProject(id: string): Promise<boolean>;
}

/**
 * One thing worth knowing about a project, like its language, a command or a
 * rule. Its key's first part, before any dot, is its section.
 */
export interface FactRecord {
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
   * its key, which keeps its place. All in one step.
   */
  upsertFact(fact: NewFact): Promise<FactRecord>;
  getFactByKey(projectId: string, key: string): Promise<FactRecord | null>;
  /** In their order. */
  listFactsByProject(projectId: string): Promise<FactRecord[]>;
  /** `false` if there is no such fact. */
  deleteFact(id: string): Promise<boolean>;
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
  /** Also takes the tag off every fact. `false` if there is no such tag. */
  deleteTag(id: string): Promise<boolean>;
}

/** A conversation with an agent, kept across restarts. */
export interface SessionRecord {
  id: string;
  projectId: string;
  /** The agent profile, like `claude-code`. */
  agent: string;
  /** The agent's own id for it, to resume it. `null` until it first starts. */
  agentSessionId: string | null;
  createdAt: Date;
}

export type NewSession = Pick<
  SessionRecord,
  'projectId' | 'agent' | 'createdAt'
>;

export type SessionChanges = Pick<SessionRecord, 'agentSessionId'>;

export interface SessionRepository {
  createSession(session: NewSession): Promise<SessionRecord>;
  getSession(id: string): Promise<SessionRecord | null>;
  /** The project's own session. `null` if it has none yet. */
  getSessionByProject(projectId: string): Promise<SessionRecord | null>;
  /** `false` if there is no such session. */
  updateSession(id: string, changes: SessionChanges): Promise<boolean>;
}

/** One entry in a session's log. */
export interface SessionEventRecord {
  id: string;
  sessionId: string;
  /** Its place in the session's log: 1, 2, 3, … */
  seq: number;
  at: Date;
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
  readonly sessions: SessionRepository;
  readonly sessionEvents: SessionEventRepository;
  close(): Promise<void>;
}

/** Which database to open. More kinds come with more adapters. */
export type DatabaseConfig = {kind: 'sqlite'; path: string};
