import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import type {
  ProjectRecord,
  ProjectRepository,
  TaskRecord,
  TaskRepository,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import type {BinarySize, Git} from '@tukod/infra-git';
import type {Locks} from '../boards/locks';
import type {EnvLoginService} from '../projects/env-login.service';
import {ProjectNotFoundError} from '../projects/project.errors';
import type {AppSettingsService} from '../settings/app-settings.service';
import {lineOwners, type OwnedFile} from './line-owners';
import {TaskNotFoundError} from './task.errors';

export interface WorktreeServiceDeps {
  git: Git;
  locks: Locks;
  projectRepository: ProjectRepository;
  taskRepository: TaskRepository;
  workItemRepository: WorkItemRepository;
  /** Where new tasks' folders go: one folder per project key inside it. */
  appSettingsService: Pick<AppSettingsService, 'worktreeRoot'>;
  /** Copies the project's .env files in, as the person picked. */
  envLoginService: Pick<EnvLoginService, 'copyFiles'>;
}

/** What would be lost if the task's folder were deleted now. */
export interface Leftovers {
  /** Changed files in its folder that the project's own folder doesn't have. */
  uncommitted: string[];
  /** The commits in its folder that no branch has, newest first. */
  commitsOnNoBranch: string[];
}

/** Everything a task changed, and which work item changed what. */
export interface TaskDiff {
  /** The unified diff, as git prints it. */
  patch: string;
  /** Whether the task's folder still exists. Without it, it's the last one seen. */
  live: boolean;
  /**
   * Where it starts: the commit, and the branch it was made from. `null`
   * when there is nothing to diff.
   */
  base: {branch: string | null; commit: string} | null;
  /** The binary files it changes, with their sizes before and after. */
  binaries: BinarySize[];
  /** Each file's changed lines, by the numbers of the work items they are of. */
  files: Array<OwnedFile<number>>;
}

/** What the snapshot says when a work item stops: what changed since the one before is its. */
const ITEM_MESSAGE = /^work item (\S+)$/;

/**
 * Each task's folder: a copy of the project's repo on no branch, made with
 * the task and removed once it is archived or deleted. Its work items are done in it one
 * at a time. A snapshot is taken when a work item starts and when it stops,
 * each on top of the one before: what changed between the two is that work
 * item's, whoever made it. They are hidden commits on no branch, and the
 * task's diff reads from them who changed what.
 */
export class WorktreeService {
  private readonly git: Git;
  private readonly locks: Locks;
  private readonly projectRepository: ProjectRepository;
  private readonly taskRepository: TaskRepository;
  private readonly workItemRepository: WorkItemRepository;
  private readonly appSettingsService: Pick<AppSettingsService, 'worktreeRoot'>;
  private readonly envLoginService: Pick<EnvLoginService, 'copyFiles'>;

  constructor({
    git,
    locks,
    projectRepository,
    taskRepository,
    workItemRepository,
    appSettingsService,
    envLoginService,
  }: WorktreeServiceDeps) {
    this.git = git;
    this.locks = locks;
    this.projectRepository = projectRepository;
    this.taskRepository = taskRepository;
    this.workItemRepository = workItemRepository;
    this.appSettingsService = appSettingsService;
    this.envLoginService = envLoginService;
  }

  /**
   * Makes the task's folder from the tip of `from`, with the project
   * folder's git-ignored .env files copied in, without what they connect to
   * on other computers unless the person picked it to stay. It goes in
   * `<root>/<project key>/<task key>`, the root as it is set now, and stays
   * there. Resolves with where it is.
   */
  async makeFolder(
    project: ProjectRecord,
    task: TaskRecord,
    from: string,
  ): Promise<string> {
    const root = await this.appSettingsService.worktreeRoot();
    const path = join(root, project.key, keyOf(project, task));
    await this.git.addWorktree(project.path, path, from);
    await this.envLoginService.copyFiles(project, path);
    await this.git.setRef(
      project.path,
      refOf(project, task, 'base'),
      await this.git.head(path),
    );
    return path;
  }

  /**
   * Removes the task's folder. With `forget`, its snapshots go too; without,
   * its diff can still be read. One removed already, or only in part, ends
   * the same: what is left of it is never snapshotted over how it was.
   */
  async removeFolder(
    taskId: string,
    {forget}: {forget: boolean},
  ): Promise<void> {
    const {project, task} = await this.scope(taskId);
    await this.locks.run(folderLock(task.id), async () => {
      if (task.worktreePath !== null) {
        if (!forget && isWhole(task.worktreePath)) {
          await this.snapshot(project, task, 'now', '');
        }
        await this.git.removeWorktree(project.path, task.worktreePath);
      }
      await this.taskRepository.updateTask(task.id, {worktreePath: null});
      if (forget) {
        await this.git.deleteRefs(project.path, refOf(project, task, ''));
      }
    });
  }

  /**
   * A work item starts: what changed in the folder since the last snapshot
   * was made while none was being done, so it's nobody's.
   */
  async itemStarted(item: WorkItemRecord): Promise<void> {
    await this.step(item.taskId, 'between work items');
  }

  /** A work item stops: what changed in the folder since it started is its. */
  async itemStopped(item: WorkItemRecord): Promise<void> {
    await this.step(item.taskId, `work item ${item.id}`);
  }

  /** What would be lost if the task's folder were deleted now. */
  async leftovers(taskId: string): Promise<Leftovers> {
    const {project, task} = await this.scope(taskId);
    const folder = task.worktreePath;
    if (folder === null || !isWhole(folder)) {
      return {uncommitted: [], commitsOnNoBranch: []};
    }
    return this.locks.run(folderLock(task.id), async () => {
      const uncommitted: string[] = [];
      for (const {path, status} of await this.git.changedPaths(folder)) {
        if (!(await sameFile(join(folder, path), join(project.path, path)))) {
          uncommitted.push(status.includes('D') ? `${path} (deleted)` : path);
        }
      }
      const commitsOnNoBranch = await this.git.commitsOnNoBranch(
        folder,
        await this.git.head(folder),
      );
      return {uncommitted, commitsOnNoBranch};
    });
  }

  /**
   * Everything the task changed, from where its folder started to its folder
   * now, or as it was last once the folder is gone; with the work items that
   * changed each part of it.
   */
  async taskDiff(taskId: string): Promise<TaskDiff> {
    const {project, task} = await this.scope(taskId);
    const live = task.worktreePath !== null && isWhole(task.worktreePath);
    const none = {patch: '', live, base: null, binaries: [], files: []};
    const ends = await this.ends(project, task);
    if (ends === null) return none;
    const {from, to} = ends;
    const items = await this.workItemRepository.listWorkItemsByTask(task.id);
    const numbers = new Map(items.map(item => [item.id, item.number]));
    const [patch, binaries, files] = await Promise.all([
      this.git.diff(project.path, from, to),
      this.git.binarySizes(project.path, from, to),
      lineOwners(this.git, project.path, {
        from,
        to,
        order: items.map(item => item.number),
        ownerOf: ({message}) =>
          numbers.get(ITEM_MESSAGE.exec(message)?.[1] ?? '') ?? null,
      }),
    ]);
    return {
      patch,
      live,
      base: {branch: task.fromBranch, commit: from},
      binaries,
      files,
    };
  }

  /** A file's text at one side of the task's diff, by the blob its patch names. */
  async fileText(taskId: string, blob: string): Promise<string> {
    const {project} = await this.scope(taskId);
    return this.git.blobText(project.path, blob);
  }

  /** The files the task's changes touch now. */
  async changedFiles(taskId: string): Promise<string[]> {
    const {project, task} = await this.scope(taskId);
    const ends = await this.ends(project, task);
    return ends === null
      ? []
      : this.git.changedBetween(project.path, ends.from, ends.to);
  }

  /**
   * Where the task's diff starts, and the folder as it is now, or was last.
   * `null` if it never had one.
   */
  private async ends(
    project: ProjectRecord,
    task: TaskRecord,
  ): Promise<{from: string; to: string} | null> {
    const from = await this.git.resolveRef(
      project.path,
      refOf(project, task, 'base'),
    );
    if (from === null) return null;
    if (task.worktreePath === null || !isWhole(task.worktreePath)) {
      const to = await this.git.resolveRef(
        project.path,
        refOf(project, task, 'now'),
      );
      return to === null ? null : {from, to};
    }
    // What the work item being done now has changed so far is its already.
    const items = await this.workItemRepository.listWorkItemsByTask(task.id);
    const active = items.find(item => item.status === 'active');
    const to = await this.locks.run(folderLock(task.id), () =>
      this.snapshot(
        project,
        task,
        'now',
        active ? `work item ${active.id}` : '',
      ),
    );
    return {from, to};
  }

  /** Snapshots the task's folder as the next of its steps. */
  private async step(taskId: string, message: string): Promise<void> {
    const {project, task} = await this.scope(taskId);
    if (task.worktreePath === null || !isWhole(task.worktreePath)) return;
    await this.locks.run(folderLock(task.id), async () => {
      const step = await this.snapshot(project, task, 'steps', message);
      // It is the last one seen, should the folder go.
      await this.git.setRef(project.path, refOf(project, task, 'now'), step);
    });
  }

  /** Snapshots the task's folder on top of its last step, under `name`. */
  private async snapshot(
    project: ProjectRecord,
    task: TaskRecord,
    name: 'steps' | 'now',
    message: string,
  ): Promise<string> {
    const parent =
      (await this.git.resolveRef(
        project.path,
        refOf(project, task, 'steps'),
      )) ??
      (await this.git.resolveRef(project.path, refOf(project, task, 'base')));
    return this.git.snapshot(
      task.worktreePath as string,
      refOf(project, task, name),
      {
        ...(parent !== null && {parent}),
        message: message || 'between work items',
      },
    );
  }

  private async scope(
    taskId: string,
  ): Promise<{project: ProjectRecord; task: TaskRecord}> {
    const task = await this.taskRepository.getTask(taskId);
    if (task === null) throw new TaskNotFoundError(taskId);
    const project = await this.projectRepository.getProject(task.projectId);
    if (project === null) throw new ProjectNotFoundError(task.projectId);
    return {project, task};
  }
}

/** Whether the folder is there, and is still a copy of the repo. */
const isWhole = (folder: string) => existsSync(join(folder, '.git'));

/** A task's folder is snapshotted, read and removed one at a time. */
const folderLock = (taskId: string) => `folder:${taskId}`;

function keyOf(project: ProjectRecord, task: TaskRecord): string {
  return `${project.key}-${task.number}`;
}

/** One of the refs the task's snapshots are kept under, on no branch. */
function refOf(
  project: ProjectRecord,
  task: TaskRecord,
  name: 'base' | 'steps' | 'now' | '',
): string {
  return `refs/tukod/${keyOf(project, task)}/${name}`;
}

/** Whether two files have the same bytes, or are both missing. */
async function sameFile(a: string, b: string): Promise<boolean> {
  const left = existsSync(a);
  const right = existsSync(b);
  if (left !== right) return false;
  if (!left) return true;
  const [one, two] = await Promise.all([readFile(a), readFile(b)]);
  return one.equals(two);
}
