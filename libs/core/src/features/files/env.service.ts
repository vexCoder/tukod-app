import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import type {
  EnvFile,
  EnvRecord,
  EnvRepository,
  ProjectRecord,
  ProjectRepository,
} from '@tukod/infra-db';
import type {Git} from '@tukod/infra-git';
import {ProjectNotFoundError} from '../projects/project.errors';
import {
  EnvNotFoundError,
  NotAnEnvFileError,
  NotIgnoredError,
  VersionInUseError,
} from './files.errors';
import {checkedName, isEnvFile, pathInProject} from './naming';
import type {TaskFilesService} from './task-files.service';

export interface EnvServiceDeps {
  projectRepository: ProjectRepository;
  envRepository: EnvRepository;
  git: Pick<Git, 'ignoredEnvFiles' | 'isIgnored'>;
  taskFilesService: Pick<TaskFilesService, 'envChanged' | 'tasksWithEnv'>;
}

/** An env without what is in it. */
export type EnvInfo = Omit<EnvRecord, 'files'>;

export interface NewEnvInput {
  name: string;
  /** The env to start from: `null` for Default. Without one, it starts from `text`. */
  copyOf?: string | null;
  /** What its .env says, where the project has its own. */
  text?: string;
}

/**
 * A project's envs: named sets of .env files its tasks can have in place of
 * the project's own. Those are Default, which is only ever read.
 */
export class EnvService {
  private readonly projectRepository: ProjectRepository;
  private readonly envRepository: EnvRepository;
  private readonly git: Pick<Git, 'ignoredEnvFiles' | 'isIgnored'>;
  private readonly taskFilesService: Pick<
    TaskFilesService,
    'envChanged' | 'tasksWithEnv'
  >;

  constructor({
    projectRepository,
    envRepository,
    git,
    taskFilesService,
  }: EnvServiceDeps) {
    this.projectRepository = projectRepository;
    this.envRepository = envRepository;
    this.git = git;
    this.taskFilesService = taskFilesService;
  }

  /** By name, ignoring case, without Default. */
  async listEnvs(projectId: string): Promise<EnvInfo[]> {
    const envs = await this.envRepository.listEnvsByProject(projectId);
    return envs.map(infoOf);
  }

  /** The env's files as they are now; the project's own for `null`. */
  async readEnv(projectId: string, envId: string | null): Promise<EnvFile[]> {
    if (envId === null) return this.ownFiles(await this.project(projectId));
    const env = await this.env(envId);
    if (env.projectId !== projectId) throw new EnvNotFoundError(envId);
    return env.files;
  }

  /** Adds an env: a copy of another, or one with the text given. */
  async addEnv(
    projectId: string,
    {name, copyOf, text = ''}: NewEnvInput,
  ): Promise<EnvInfo> {
    const project = await this.project(projectId);
    const envs = await this.envRepository.listEnvsByProject(projectId);
    const checked = checkedName(
      name,
      envs.map(env => env.name),
    );
    const files =
      copyOf === undefined
        ? [{path: await this.firstPath(project), text}]
        : await this.readEnv(projectId, copyOf);
    return infoOf(
      await this.envRepository.createEnv({
        projectId,
        name: checked,
        files: await this.checkedFiles(project, files),
      }),
    );
  }

  async renameEnv(envId: string, name: string): Promise<void> {
    const env = await this.env(envId);
    const envs = await this.envRepository.listEnvsByProject(env.projectId);
    await this.envRepository.updateEnv(envId, {
      name: checkedName(
        name,
        envs.filter(({id}) => id !== envId).map(other => other.name),
      ),
    });
  }

  /** Replaces what is in it, in the folders of the tasks that have it too. */
  async saveEnv(envId: string, files: readonly EnvFile[]): Promise<void> {
    const env = await this.env(envId);
    const project = await this.project(env.projectId);
    const checked = await this.checkedFiles(project, files);
    await this.envRepository.updateEnv(envId, {files: checked});
    await this.taskFilesService.envChanged(
      {...env, files: checked},
      env.files.map(({path}) => path),
    );
  }

  /** Refused while a task that isn't archived has it: it would get Default without a word. */
  async removeEnv(envId: string): Promise<void> {
    const env = await this.env(envId);
    const tasks = await this.taskFilesService.tasksWithEnv(
      env.projectId,
      envId,
    );
    if (tasks.length > 0) throw new VersionInUseError(env.name, tasks);
    await this.envRepository.deleteEnv(envId);
  }

  /** Where the project has its .env: at its top, or else its first one. */
  private async firstPath({path}: ProjectRecord): Promise<string> {
    const own = await this.git.ignoredEnvFiles(path);
    return own.includes('.env') ? '.env' : (own[0] ?? '.env');
  }

  private async ownFiles({path: folder}: ProjectRecord): Promise<EnvFile[]> {
    const paths = await this.git.ignoredEnvFiles(folder);
    return Promise.all(
      paths.map(async path => ({
        path,
        text: await readFile(join(folder, path), 'utf8'),
      })),
    );
  }

  /** The files by their path in the project: each a .env one that git ignores. */
  private checkedFiles(
    project: ProjectRecord,
    files: readonly EnvFile[],
  ): Promise<EnvFile[]> {
    return Promise.all(
      files.map(async ({path: typed, text}) => {
        const path = pathInProject(project.path, typed);
        if (!isEnvFile(path)) throw new NotAnEnvFileError(path);
        if (!(await this.git.isIgnored(project.path, path))) {
          throw new NotIgnoredError(path);
        }
        return {path, text};
      }),
    );
  }

  private async env(id: string): Promise<EnvRecord> {
    const env = await this.envRepository.getEnv(id);
    if (env === null) throw new EnvNotFoundError(id);
    return env;
  }

  private async project(id: string): Promise<ProjectRecord> {
    const project = await this.projectRepository.getProject(id);
    if (project === null) throw new ProjectNotFoundError(id);
    return project;
  }
}

function infoOf(env: EnvRecord): EnvInfo {
  const {files: _, ...info} = env;
  return info;
}
