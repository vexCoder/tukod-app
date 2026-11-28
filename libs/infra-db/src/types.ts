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
  /** `false` if there is no such project. */
  deleteProject(id: string): Promise<boolean>;
}

export interface Database {
  readonly projects: ProjectRepository;
  close(): Promise<void>;
}

/** Which database to open. More kinds come with more adapters. */
export type DatabaseConfig = {kind: 'sqlite'; path: string};
