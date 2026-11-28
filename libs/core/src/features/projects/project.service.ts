import {basename, resolve} from 'node:path';
import type {ProjectRecord, ProjectRepository} from '@tukod/infra-db';
import type {Git} from '@tukod/infra-git';
import {
  AlreadyAGitRepoError,
  BlankProjectNameError,
  NotAGitRepoError,
  ProjectAlreadyAddedError,
  ProjectNotFoundError,
  UnknownBaseBranchError,
} from './project.errors';

export interface ProjectServiceDeps {
  projectRepository: ProjectRepository;
  git: Git;
}

/** A folder's repo, as seen before it's added. */
export interface RepoInfo {
  /** The repo's top folder. */
  root: string;
  branches: string[];
}

export interface ProjectInput {
  folder: string;
  /** The branch tickets start from, like `dev`. */
  baseBranch: string;
  /** Defaults to the repo's folder name. */
  name?: string;
}

/** Adds, creates and keeps the list of projects. A project is one git repo. */
export class ProjectService {
  private readonly projectRepository: ProjectRepository;
  private readonly git: Git;

  constructor({projectRepository, git}: ProjectServiceDeps) {
    this.projectRepository = projectRepository;
    this.git = git;
  }

  /** Looks at the repo `folder` is in, so a base branch can be picked. */
  async inspectFolder(folder: string): Promise<RepoInfo> {
    const root = await this.git.getRepoRoot(folder);
    if (root === null) {
      throw new NotAGitRepoError(folder);
    }
    return {root, branches: await this.git.listBranches(root)};
  }

  /** Adds an existing repo. A folder inside it adds the whole repo. */
  async addProject({
    folder,
    baseBranch,
    name,
  }: ProjectInput): Promise<ProjectRecord> {
    const {root, branches} = await this.inspectFolder(folder);
    if (!branches.includes(baseBranch)) {
      throw new UnknownBaseBranchError(root, baseBranch);
    }
    return this.save(root, baseBranch, projectName(name ?? basename(root)));
  }

  /** Makes `folder` a new repo on `baseBranch`, creating it if it's missing. */
  async createProject({
    folder,
    baseBranch,
    name,
  }: ProjectInput): Promise<ProjectRecord> {
    const path = resolve(folder);
    const checkedName = projectName(name ?? basename(path));
    if ((await this.git.getRepoRoot(path)) !== null) {
      throw new AlreadyAGitRepoError(path);
    }
    const root = await this.git.createRepo(path, baseBranch);
    return this.save(root, baseBranch, checkedName);
  }

  /** By name, ignoring case. */
  listProjects(): Promise<ProjectRecord[]> {
    return this.projectRepository.listProjects();
  }

  getProject(id: string): Promise<ProjectRecord | null> {
    return this.projectRepository.getProject(id);
  }

  async renameProject(id: string, name: string): Promise<void> {
    if (
      !(await this.projectRepository.updateProject(id, {
        name: projectName(name),
      }))
    ) {
      throw new ProjectNotFoundError(id);
    }
  }

  /** Forgets the project. Its folder and repo are left as they are. */
  async removeProject(id: string): Promise<void> {
    if (!(await this.projectRepository.deleteProject(id))) {
      throw new ProjectNotFoundError(id);
    }
  }

  private async save(
    root: string,
    baseBranch: string,
    name: string,
  ): Promise<ProjectRecord> {
    if ((await this.projectRepository.getProjectByPath(root)) !== null) {
      throw new ProjectAlreadyAddedError(root);
    }
    return this.projectRepository.createProject({
      name,
      path: root,
      baseBranch,
      createdAt: new Date(),
    });
  }
}

/** A project's name, trimmed. A blank name is refused. */
function projectName(name: string): string {
  const trimmed = name.trim();
  if (trimmed === '') {
    throw new BlankProjectNameError();
  }
  return trimmed;
}
