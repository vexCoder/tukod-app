import {existsSync} from 'node:fs';
import {copyFile, mkdir, rm, writeFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import type {
  EnvRecord,
  EnvRepository,
  FilePick,
  FileVersionInfo,
  FileVersionRepository,
  PickedBy,
  ProjectFileRecord,
  ProjectFileRepository,
  ProjectRecord,
  ProjectRepository,
  TaskRecord,
  TaskRepository,
} from '@tukod/infra-db';
import type {Git} from '@tukod/infra-git';
import type {BoardEvents} from '../boards/board-events';
import {folderLock, type Locks} from '../boards/locks';
import {ProjectNotFoundError} from '../projects/project.errors';
import {NoWorktreeError, TaskNotFoundError} from '../tasks/task.errors';
import {
  EnvNotFoundError,
  FileVersionNotFoundError,
  ProjectFileNotFoundError,
} from './files.errors';
import {DEFAULT, sameName} from './naming';

export interface TaskFilesServiceDeps {
  projectRepository: ProjectRepository;
  taskRepository: TaskRepository;
  envRepository: EnvRepository;
  projectFileRepository: ProjectFileRepository;
  fileVersionRepository: FileVersionRepository;
  git: Pick<Git, 'ignoredEnvFiles'>;
  locks: Locks;
  boardEvents: BoardEvents;
}

/** What a new task gets: `null`, or a file left out, is Default. */
export interface TaskFilesInput {
  envId?: string | null;
  files?: ReadonlyArray<{fileId: string; versionId: string | null}>;
}

/** The same, by the names agents know them by. */
export interface NamedTaskFiles {
  env?: string;
  files?: ReadonlyArray<{path: string; version: string}>;
}

/** A task's picks, as they are kept. */
export type TaskPicks = Pick<TaskRecord, 'envId' | 'envBy' | 'filePicks'>;

/**
 * Which env and which version of each of the project's files a task has, and
 * putting them in its folder. Default is the project's own: its git-ignored
 * .env files, and the file at the path if there is one.
 */
export class TaskFilesService {
  private readonly projectRepository: ProjectRepository;
  private readonly taskRepository: TaskRepository;
  private readonly envRepository: EnvRepository;
  private readonly projectFileRepository: ProjectFileRepository;
  private readonly fileVersionRepository: FileVersionRepository;
  private readonly git: Pick<Git, 'ignoredEnvFiles'>;
  private readonly locks: Locks;
  private readonly boardEvents: BoardEvents;

  constructor({
    projectRepository,
    taskRepository,
    envRepository,
    projectFileRepository,
    fileVersionRepository,
    git,
    locks,
    boardEvents,
  }: TaskFilesServiceDeps) {
    this.projectRepository = projectRepository;
    this.taskRepository = taskRepository;
    this.envRepository = envRepository;
    this.projectFileRepository = projectFileRepository;
    this.fileVersionRepository = fileVersionRepository;
    this.git = git;
    this.locks = locks;
    this.boardEvents = boardEvents;
  }

  /** What a new task is saved with. One that isn't the project's is refused. */
  async picksFor(
    projectId: string,
    {envId = null, files = []}: TaskFilesInput,
    by: PickedBy,
  ): Promise<TaskPicks> {
    if (envId !== null) await this.env(projectId, envId);
    const filePicks: FilePick[] = [];
    for (const {fileId, versionId} of files) {
      await this.version(projectId, fileId, versionId);
      if (versionId !== null) filePicks.push({fileId, versionId, by});
    }
    return {envId, envBy: envId === null ? null : by, filePicks};
  }

  /** The ids of what agents name. A name the project doesn't have is refused. */
  async idsOf(
    projectId: string,
    {env, files}: NamedTaskFiles,
  ): Promise<TaskFilesInput> {
    const found: TaskFilesInput = {};
    if (env !== undefined) {
      const envs = await this.envRepository.listEnvsByProject(projectId);
      const named = envs.find(({name}) => sameName(name, env));
      if (!named && !sameName(env, DEFAULT)) throw new EnvNotFoundError(env);
      found.envId = named?.id ?? null;
    }
    if (files !== undefined) {
      const listed =
        await this.projectFileRepository.listFilesByProject(projectId);
      found.files = await Promise.all(
        files.map(async ({path, version}) => {
          const file = listed.find(one => one.path === path);
          if (!file) throw new ProjectFileNotFoundError(path);
          const versions = await this.fileVersionRepository.listVersionsByFile(
            file.id,
          );
          const named = versions.find(({name}) => sameName(name, version));
          if (!named && !sameName(version, DEFAULT)) {
            throw new FileVersionNotFoundError(version);
          }
          return {fileId: file.id, versionId: named?.id ?? null};
        }),
      );
    }
    return found;
  }

  /** Puts a new task's .env files and files in the folder just made for it. */
  async fillFolder(
    project: ProjectRecord,
    task: TaskPicks,
    folder: string,
  ): Promise<void> {
    await this.putEnv(project, folder, await this.envOf(task));
    const files = await this.projectFileRepository.listFilesByProject(
      project.id,
    );
    for (const file of files) {
      await this.putFile(project, folder, file, versionIdOf(task, file.id));
    }
  }

  /**
   * Gives the task another env, `null` for Default, or other versions of its
   * files, and puts them in its folder in place of what it had. What runs
   * there reads them the next time it starts. What isn't given stays.
   */
  async setFiles(
    taskId: string,
    {envId, files = []}: TaskFilesInput,
    by: PickedBy,
  ): Promise<void> {
    await this.locks.run(folderLock(taskId), async () => {
      const {project, task, folder} = await this.scope(taskId);
      const changes: Partial<TaskPicks> = {};
      if (envId !== undefined && envId !== task.envId) {
        const env = envId === null ? null : await this.env(project.id, envId);
        const had = await this.envPaths(project, await this.envOf(task));
        await this.putEnv(project, folder, env, had);
        Object.assign(changes, {envId, envBy: by});
      }
      let filePicks = task.filePicks;
      for (const {fileId, versionId} of files) {
        const file = await this.version(project.id, fileId, versionId);
        if (versionId === versionIdOf(task, fileId)) continue;
        await this.putFile(project, folder, file, versionId);
        filePicks = filePicks.filter(pick => pick.fileId !== fileId);
        if (versionId !== null) {
          filePicks = [...filePicks, {fileId, versionId, by}];
        }
      }
      if (filePicks !== task.filePicks) changes.filePicks = filePicks;
      if (Object.keys(changes).length === 0) return;
      await this.taskRepository.updateTask(taskId, changes);
      this.boardEvents.changed(taskId);
    });
  }

  /** Puts an env that was just changed in the folders of the tasks that have it. */
  async envChanged(env: EnvRecord, had: readonly string[]): Promise<void> {
    const project = await this.project(env.projectId);
    for (const task of await this.openTasks(project.id)) {
      if (task.envId !== env.id) continue;
      await this.inFolder(task.id, folder =>
        this.putEnv(project, folder, env, had),
      );
    }
  }

  /** Puts a version that was just changed in the folders of the tasks that have it. */
  async versionChanged(fileId: string, versionId: string): Promise<void> {
    const file = await this.projectFileRepository.getFile(fileId);
    if (file === null) throw new ProjectFileNotFoundError(fileId);
    const project = await this.project(file.projectId);
    for (const task of await this.openTasks(project.id)) {
      if (versionIdOf(task, fileId) !== versionId) continue;
      await this.inFolder(task.id, folder =>
        this.putFile(project, folder, file, versionId),
      );
    }
  }

  /** The keys of the tasks that aren't archived and have this env. */
  async tasksWithEnv(projectId: string, envId: string): Promise<string[]> {
    return this.keysOf(projectId, task => task.envId === envId);
  }

  /** The keys of the tasks that aren't archived and have this version. */
  async tasksWithVersion(
    projectId: string,
    versionId: string,
  ): Promise<string[]> {
    return this.keysOf(projectId, task =>
      task.filePicks.some(pick => pick.versionId === versionId),
    );
  }

  /**
   * The project's envs and files with their versions, by name, for an agent;
   * with what a task has of each, if one is given. Never what is in them.
   */
  async describe(projectId: string, task?: TaskPicks): Promise<string> {
    const envs = await this.envRepository.listEnvsByProject(projectId);
    const files =
      await this.projectFileRepository.listFilesByProject(projectId);
    const line = (
      what: string,
      versions: ReadonlyArray<{id: string; name: string}>,
      has: string | null | undefined,
    ) => {
      const names = [{id: null, name: DEFAULT}, ...versions].map(({id, name}) =>
        id === has ? `${name} (the task has this one)` : name,
      );
      return `- ${what}: ${names.join(', ')}`;
    };
    const versions = await Promise.all(
      files.map(file => this.fileVersionRepository.listVersionsByFile(file.id)),
    );
    return [
      line('env', envs, task && task.envId),
      ...files.map((file, at) =>
        line(file.path, versions[at] ?? [], task && versionIdOf(task, file.id)),
      ),
    ].join('\n');
  }

  /** The env's files in the folder; Default's are the project's own. What it had and this one hasn't goes. */
  private async putEnv(
    project: ProjectRecord,
    folder: string,
    env: EnvRecord | null,
    had: readonly string[] = [],
  ): Promise<void> {
    const now = await this.envPaths(project, env);
    for (const path of had) {
      if (!now.includes(path)) await rm(join(folder, path), {force: true});
    }
    for (const path of now) {
      const target = await madeRoom(folder, path);
      const text = env?.files.find(file => file.path === path)?.text;
      if (text === undefined) await copyFile(join(project.path, path), target);
      else await writeFile(target, text);
    }
  }

  /** One of the project's files in the folder: a version, or its own; none, if it has none. */
  private async putFile(
    project: ProjectRecord,
    folder: string,
    {path}: ProjectFileRecord,
    versionId: string | null,
  ): Promise<void> {
    const version =
      versionId === null
        ? null
        : await this.fileVersionRepository.getVersion(versionId);
    const own = join(project.path, path);
    if (version !== null) {
      await writeFile(await madeRoom(folder, path), version.content);
    } else if (existsSync(own)) {
      await copyFile(own, await madeRoom(folder, path));
    } else {
      await rm(join(folder, path), {force: true});
    }
  }

  private envPaths(
    project: ProjectRecord,
    env: EnvRecord | null,
  ): Promise<string[]> {
    return env === null
      ? this.git.ignoredEnvFiles(project.path)
      : Promise.resolve(env.files.map(({path}) => path));
  }

  private async envOf({envId}: TaskPicks): Promise<EnvRecord | null> {
    return envId === null ? null : this.envRepository.getEnv(envId);
  }

  private async env(projectId: string, envId: string): Promise<EnvRecord> {
    const env = await this.envRepository.getEnv(envId);
    if (env?.projectId !== projectId) throw new EnvNotFoundError(envId);
    return env;
  }

  /** The project's file, once the version is known to be one of its. */
  private async version(
    projectId: string,
    fileId: string,
    versionId: string | null,
  ): Promise<ProjectFileRecord> {
    const file = await this.projectFileRepository.getFile(fileId);
    if (file?.projectId !== projectId) {
      throw new ProjectFileNotFoundError(fileId);
    }
    if (versionId !== null) {
      const versions: FileVersionInfo[] =
        await this.fileVersionRepository.listVersionsByFile(fileId);
      if (!versions.some(({id}) => id === versionId)) {
        throw new FileVersionNotFoundError(versionId);
      }
    }
    return file;
  }

  /** Does `work` in the task's folder, if it still has one. */
  private async inFolder(
    taskId: string,
    work: (folder: string) => Promise<void>,
  ): Promise<void> {
    await this.locks.run(folderLock(taskId), async () => {
      const task = await this.taskRepository.getTask(taskId);
      const folder = task?.worktreePath ?? null;
      if (folder !== null && existsSync(folder)) await work(folder);
    });
  }

  private async openTasks(projectId: string): Promise<TaskRecord[]> {
    const tasks = await this.taskRepository.listTasksByProject(projectId);
    return tasks.filter(task => task.archivedAt === null);
  }

  private async keysOf(
    projectId: string,
    has: (task: TaskRecord) => boolean,
  ): Promise<string[]> {
    const {key} = await this.project(projectId);
    return (await this.openTasks(projectId))
      .filter(has)
      .map(task => `${key}-${task.number}`);
  }

  private async scope(
    taskId: string,
  ): Promise<{project: ProjectRecord; task: TaskRecord; folder: string}> {
    const task = await this.taskRepository.getTask(taskId);
    if (task === null) throw new TaskNotFoundError(taskId);
    const project = await this.project(task.projectId);
    const folder = task.worktreePath;
    if (folder === null || !existsSync(folder)) {
      throw new NoWorktreeError(`${project.key}-${task.number}`);
    }
    return {project, task, folder};
  }

  private async project(id: string): Promise<ProjectRecord> {
    const project = await this.projectRepository.getProject(id);
    if (project === null) throw new ProjectNotFoundError(id);
    return project;
  }
}

/** The version of the file the task has. `null` for Default. */
export function versionIdOf(
  {filePicks}: Pick<TaskRecord, 'filePicks'>,
  fileId: string,
): string | null {
  return filePicks.find(pick => pick.fileId === fileId)?.versionId ?? null;
}

/** Where the file goes in the folder, once the folder it is in is there. */
async function madeRoom(folder: string, path: string): Promise<string> {
  const target = join(folder, path);
  await mkdir(dirname(target), {recursive: true});
  return target;
}
