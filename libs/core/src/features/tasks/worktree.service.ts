import {existsSync} from 'node:fs';
import {copyFile, mkdir, readFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import type {
  ProjectRecord,
  ProjectRepository,
  TaskRecord,
  TaskRepository,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import type {BinarySize, Git} from '@tukod/infra-git';
import type {CommandResult, Shell} from '@tukod/infra-shell';
import {OwnWorkItemError} from '../boards/board.errors';
import type {Locks} from '../boards/locks';
import {ProjectNotFoundError} from '../projects/project.errors';
import type {AppSettingsService} from '../settings/app-settings.service';
import {NoWorktreeError, TaskNotFoundError} from './task.errors';
import {WorkItemNotFoundError} from './work-item.errors';

export interface WorktreeServiceDeps {
  git: Git;
  shell: Shell;
  locks: Locks;
  projectRepository: ProjectRepository;
  taskRepository: TaskRepository;
  workItemRepository: WorkItemRepository;
  /** Where new tasks' folders go: one folder per project key inside it. */
  appSettingsService: Pick<AppSettingsService, 'worktreeRoot'>;
}

/** Files bigger than this are left out of work items' folders. */
export const BIG_FILE_BYTES = 1024 * 1024;

/** How sending a work item's change to the combined folder went. */
export interface SendResult {
  ok: boolean;
  /** The files that clashed with what is in the combined folder. Nothing changed there. */
  conflicts: string[];
  message: string | null;
}

/** What would be lost if the task's folders were deleted now. */
export interface Leftovers {
  /** Changed files in the combined folder that the project's own folder doesn't have. */
  uncommitted: string[];
  /** How many commits in the combined folder no branch has. */
  commitsOnNoBranch: number;
  /** Work items with changes in their folders they never sent, and which files. */
  unsent: Array<{number: number; files: string[]}>;
}

/** A diff, and what it's between. */
export interface FolderDiff {
  /** The unified diff, as git prints it. */
  patch: string;
  /** Whether the folder it came from still exists. Without it, it's the last one seen. */
  live: boolean;
  /**
   * Where it starts: the commit, and for the whole task the branch it was
   * made from. `null` when there is nothing to diff.
   */
  base: {branch: string | null; commit: string} | null;
  /** The binary files it changes, with their sizes before and after. */
  binaries: BinarySize[];
}

/**
 * Each task's folders, made and removed only at the edges of its life: its
 * combined folder when the task is made, a folder for each work item when
 * the work item is, both on no branch. A work item's folder is for changing
 * code only; everything runs in the combined folder, one command at a time,
 * and a work item's agent sends its change there, replacing what it sent
 * before. Snapshots of the folders are kept under hidden refs, for diffs.
 */
export class WorktreeService {
  private readonly git: Git;
  private readonly shell: Shell;
  private readonly locks: Locks;
  private readonly projectRepository: ProjectRepository;
  private readonly taskRepository: TaskRepository;
  private readonly workItemRepository: WorkItemRepository;
  private readonly appSettingsService: Pick<AppSettingsService, 'worktreeRoot'>;

  constructor({
    git,
    shell,
    locks,
    projectRepository,
    taskRepository,
    workItemRepository,
    appSettingsService,
  }: WorktreeServiceDeps) {
    this.git = git;
    this.shell = shell;
    this.locks = locks;
    this.projectRepository = projectRepository;
    this.taskRepository = taskRepository;
    this.workItemRepository = workItemRepository;
    this.appSettingsService = appSettingsService;
  }

  /**
   * Makes the task's combined folder from the tip of `from`, with the
   * project folder's git-ignored .env files copied in. Its folders go in
   * `<root>/<project key>/<task key>`, the root as it is set now, and stay
   * there. Resolves with where it is.
   */
  async makeCombined(
    project: ProjectRecord,
    task: TaskRecord,
    from: string,
  ): Promise<string> {
    const root = await this.appSettingsService.worktreeRoot();
    const path = join(root, project.key, keyOf(project, task), 'combined');
    await this.git.addWorktree(project.path, path, from);
    await this.copyEnv(project, path);
    await this.git.setRef(
      project.path,
      this.ref(project, task, 'combined', 'base'),
      await this.git.head(path),
    );
    return path;
  }

  /**
   * Makes the work item's own folder from the combined folder as it is now,
   * uncommitted work and all, leaving big files out, beside the combined
   * folder. Saves where it is on the work item. Does nothing for a task
   * without a combined folder.
   */
  async makeItemFolder(itemId: string): Promise<string | null> {
    const {project, task, item} = await this.scope(itemId);
    if (task.worktreePath === null || !existsSync(task.worktreePath)) {
      return null;
    }
    return this.locks.run(combinedLock(task.id), async () => {
      const combined = task.worktreePath as string;
      const base = await this.git.snapshot(
        combined,
        this.ref(project, task, `W${item.number}`, 'base'),
      );
      const leaveOut = await this.git.filesOver(
        project.path,
        base,
        BIG_FILE_BYTES,
      );
      const path = join(dirname(combined), `W${item.number}`);
      await this.git.addWorktree(project.path, path, base, {leaveOut});
      await this.workItemRepository.updateWorkItem(item.id, {
        worktreePath: path,
      });
      return path;
    });
  }

  /**
   * Removes the work item's folder, and its refs. With `takeOut`, what it
   * sent to the combined folder is taken back out of it first.
   */
  async removeItemFolder(
    itemId: string,
    {takeOut}: {takeOut: boolean},
  ): Promise<void> {
    const {project, task, item} = await this.scope(itemId);
    await this.locks.run(combinedLock(task.id), async () => {
      const base = this.ref(project, task, `W${item.number}`, 'base');
      const sent = this.ref(project, task, `W${item.number}`, 'sent');
      const combined = task.worktreePath;
      if (
        takeOut &&
        combined !== null &&
        existsSync(combined) &&
        (await this.git.resolveRef(project.path, sent)) !== null
      ) {
        const patch = await this.git.patch(project.path, base, sent);
        await this.git.apply(combined, patch, {reverse: true});
      }
      if (item.worktreePath !== null && existsSync(item.worktreePath)) {
        await this.git.removeWorktree(project.path, item.worktreePath);
      }
      await this.git.deleteRefs(
        project.path,
        `${this.prefix(project, task)}W${item.number}/`,
      );
      await this.workItemRepository.updateWorkItem(item.id, {
        worktreePath: null,
      });
    });
  }

  /**
   * Removes every one of the task's folders. With `forget`, its refs go too;
   * without, its diffs can still be read.
   */
  async removeAll(taskId: string, {forget}: {forget: boolean}): Promise<void> {
    const task = await this.task(taskId);
    const project = await this.project(task.projectId);
    await this.locks.run(combinedLock(task.id), async () => {
      const items = await this.workItemRepository.listWorkItemsByTask(task.id);
      // Kept as they were last, so their diffs can still be read.
      const keep = async (folder: string, owner: string) => {
        if (forget) return;
        await this.git.snapshot(
          folder,
          this.ref(project, task, owner, `snap/${Date.now()}-final`),
        );
      };
      for (const item of items) {
        if (item.worktreePath !== null && existsSync(item.worktreePath)) {
          await keep(item.worktreePath, `W${item.number}`);
          await this.git.removeWorktree(project.path, item.worktreePath);
        }
        if (item.worktreePath !== null) {
          await this.workItemRepository.updateWorkItem(item.id, {
            worktreePath: null,
          });
        }
      }
      if (task.worktreePath !== null && existsSync(task.worktreePath)) {
        await keep(task.worktreePath, 'combined');
        await this.git.removeWorktree(project.path, task.worktreePath);
      }
      await this.taskRepository.updateTask(task.id, {worktreePath: null});
      if (forget) {
        await this.git.deleteRefs(project.path, this.prefix(project, task));
      }
    });
  }

  /**
   * Snapshots the folder a session works in: the work item's own, or the
   * combined folder. Kept under the work item's or the combined folder's
   * refs, numbered by when. Does nothing once the folder is gone.
   */
  async snapshotFor(
    taskId: string,
    workItemId: string | null,
    label: string,
  ): Promise<void> {
    const task = await this.taskRepository.getTask(taskId);
    if (task === null) return;
    const project = await this.project(task.projectId);
    const item =
      workItemId === null
        ? null
        : await this.workItemRepository.getWorkItem(workItemId);
    const folder = item?.worktreePath ?? task.worktreePath;
    if (folder === null || !existsSync(folder)) return;
    const owner = item?.worktreePath ? `W${item.number}` : 'combined';
    await this.git.snapshot(
      folder,
      this.ref(project, task, owner, `snap/${Date.now()}-${label}`),
    );
  }

  /**
   * Sends the work item's folder as it is now to the combined folder,
   * replacing the version it sent before. If it clashes with what is there,
   * nothing changes in the combined folder, and the clashing files are
   * named.
   */
  async sendToCombined(itemId: string): Promise<SendResult> {
    const {project, task, item} = await this.scope(itemId);
    const {combined, folder} = this.folders(project, task, item);
    return this.locks.run(combinedLock(task.id), async () => {
      const w = `W${item.number}`;
      const sentRef = this.ref(project, task, w, 'sent');
      const now = await this.git.snapshot(
        folder,
        this.ref(project, task, w, 'now'),
      );
      const before =
        (await this.git.resolveRef(project.path, sentRef)) ??
        (this.ref(project, task, w, 'base') as string);
      const patch = await this.git.patch(project.path, before, now);
      if (patch.trim() === '') {
        return {ok: true, conflicts: [], message: null};
      }
      // Kept, so a clash can be put back exactly as it was.
      const kept = await this.git.snapshot(
        combined,
        this.ref(project, task, 'combined', 'before-send'),
      );
      const result = await this.git.apply(combined, patch);
      if (!result.ok) {
        const touched = await this.git.changedBetween(
          project.path,
          before,
          now,
        );
        await this.git.restoreFiles(combined, kept, [
          ...new Set([...touched, ...result.conflicts]),
        ]);
        return {
          ok: false,
          conflicts: result.conflicts,
          message: result.message,
        };
      }
      await this.git.setRef(project.path, sentRef, now);
      return {ok: true, conflicts: [], message: null};
    });
  }

  /**
   * Brings the combined folder as it is now into the work item's folder,
   * keeping the work item's own changes that it hasn't sent on top. Its
   * diff stays its own changes only.
   */
  async updateFromCombined(itemId: string): Promise<SendResult> {
    const {project, task, item} = await this.scope(itemId);
    const {combined, folder} = this.folders(project, task, item);
    return this.locks.run(combinedLock(task.id), async () => {
      const w = `W${item.number}`;
      const baseRef = this.ref(project, task, w, 'base');
      const sentRef = this.ref(project, task, w, 'sent');
      const mine = await this.git.snapshot(
        folder,
        this.ref(project, task, w, 'now'),
      );
      const sent = await this.git.resolveRef(project.path, sentRef);
      const since = sent ?? baseRef;
      // What it changed but never sent, to put back on top.
      const unsent = await this.git.patch(project.path, since, mine);
      const all = await this.git.snapshot(
        combined,
        this.ref(project, task, 'combined', 'for-update'),
      );
      // Its folder becomes the combined folder as it is.
      await this.git.resetHard(folder, all);
      const result = await this.git.apply(folder, unsent);
      // Its changes are now counted from the combined folder without them.
      const base = sent
        ? await this.withoutChanges(project, all, baseRef, sentRef)
        : all;
      await this.git.setRef(project.path, baseRef, base);
      await this.git.setRef(project.path, sentRef, all);
      return {
        ok: result.ok,
        conflicts: result.conflicts,
        message: result.message,
      };
    });
  }

  /**
   * Brings another work item's changes into the work item's folder, as that
   * folder is now (or, once it is gone, its last snapshot), keeping the work
   * item's own changes; where they clash, its files get conflict markers.
   * They stay the other's: the work item's diff, and what it sends, are
   * still its own changes only. `files` are the ones the other changed.
   */
  async updateFromWorkItem(
    itemId: string,
    number: number,
  ): Promise<SendResult & {files: string[]}> {
    const {project, task, item} = await this.scope(itemId);
    if (number === item.number) throw new OwnWorkItemError(number);
    const other = await this.workItemRepository.getWorkItemByNumber(
      task.id,
      number,
    );
    if (other === null) throw new WorkItemNotFoundError(number);
    const {folder} = this.folders(project, task, item);
    return this.locks.run(combinedLock(task.id), async () => {
      const theirs = `W${number}`;
      const from = await this.git.resolveRef(
        project.path,
        this.ref(project, task, theirs, 'base'),
      );
      const to =
        other.worktreePath !== null && existsSync(other.worktreePath)
          ? await this.git.snapshot(
              other.worktreePath,
              this.ref(project, task, theirs, 'now'),
            )
          : await this.latest(project, task, theirs);
      const nothing = {ok: true, conflicts: [], message: null, files: []};
      if (from === null || to === null) return nothing;
      const patch = await this.git.patch(project.path, from, to);
      if (patch.trim() === '') return nothing;
      const files = await this.git.changedBetween(project.path, from, to);
      const result = await this.git.apply(folder, patch);
      // Counted as where the work item started, so they aren't its own.
      const w = `W${item.number}`;
      for (const name of ['base', 'sent']) {
        const ref = this.ref(project, task, w, name);
        const at = await this.git.resolveRef(project.path, ref);
        if (at === null) continue;
        const moved = await this.git.applyToCommit(project.path, at, patch);
        if (moved !== null) await this.git.setRef(project.path, ref, moved);
      }
      return {...result, files};
    });
  }

  /**
   * Runs a command in the task's combined folder once the commands asked for
   * before it there are done. Its .env files are copied in afresh first.
   */
  async runInCombined(taskId: string, command: string): Promise<CommandResult> {
    const task = await this.task(taskId);
    const project = await this.project(task.projectId);
    const combined = task.worktreePath;
    if (combined === null || !existsSync(combined)) {
      throw new NoWorktreeError(keyOf(project, task));
    }
    return this.locks.run(combinedLock(task.id), async () => {
      await this.copyEnv(project, combined);
      return this.shell.run(command, {cwd: combined});
    });
  }

  /** What would be lost if the task's folders were deleted now. */
  async leftovers(taskId: string): Promise<Leftovers> {
    const task = await this.task(taskId);
    const project = await this.project(task.projectId);
    const combined = task.worktreePath;
    const none: Leftovers = {uncommitted: [], commitsOnNoBranch: 0, unsent: []};
    if (combined === null || !existsSync(combined)) return none;
    return this.locks.run(combinedLock(task.id), async () => {
      const uncommitted: string[] = [];
      for (const {path, status} of await this.git.changedPaths(combined)) {
        if (!(await sameFile(join(combined, path), join(project.path, path)))) {
          uncommitted.push(status.includes('D') ? `${path} (deleted)` : path);
        }
      }
      const commitsOnNoBranch = await this.git.commitsOnNoBranch(
        combined,
        await this.git.head(combined),
      );
      const unsent: Leftovers['unsent'] = [];
      const items = await this.workItemRepository.listWorkItemsByTask(task.id);
      for (const item of items) {
        if (item.worktreePath === null || !existsSync(item.worktreePath)) {
          continue;
        }
        const w = `W${item.number}`;
        const now = await this.git.snapshot(
          item.worktreePath,
          this.ref(project, task, w, 'now'),
        );
        const since =
          (await this.git.resolveRef(
            project.path,
            this.ref(project, task, w, 'sent'),
          )) ?? this.ref(project, task, w, 'base');
        const files = await this.git.changedBetween(project.path, since, now);
        if (files.length > 0) unsent.push({number: item.number, files});
      }
      return {uncommitted, commitsOnNoBranch, unsent};
    });
  }

  /**
   * The work item's own changes: from where its folder started to its folder
   * now, or, once its folder is gone, to the last snapshot of it.
   */
  async itemDiff(itemId: string): Promise<FolderDiff> {
    const {project, task, item} = await this.scope(itemId);
    const live = item.worktreePath !== null && existsSync(item.worktreePath);
    return this.diffOf(project, task, `W${item.number}`, {
      folder: live ? item.worktreePath : null,
      branch: null,
    });
  }

  /** Everything the task changed: the combined folder from where it started. */
  async taskDiff(taskId: string): Promise<FolderDiff> {
    const task = await this.task(taskId);
    const project = await this.project(task.projectId);
    const live = task.worktreePath !== null && existsSync(task.worktreePath);
    return this.diffOf(project, task, 'combined', {
      folder: live ? task.worktreePath : null,
      branch: task.fromBranch,
    });
  }

  /**
   * A folder's diff from where it started: to the folder now while it is
   * there, else to its last snapshot.
   */
  private async diffOf(
    project: ProjectRecord,
    task: TaskRecord,
    owner: string,
    {folder, branch}: {folder: string | null; branch: string | null},
  ): Promise<FolderDiff> {
    const live = folder !== null;
    const none = {patch: '', live, base: null, binaries: []};
    const base = await this.git.resolveRef(
      project.path,
      this.ref(project, task, owner, 'base'),
    );
    if (base === null) return {...none, live: false};
    const to = live
      ? await this.git.snapshot(folder, this.ref(project, task, owner, 'now'))
      : await this.latest(project, task, owner);
    if (to === null) return none;
    return {
      patch: await this.git.diff(project.path, base, to),
      live,
      base: {branch, commit: base},
      binaries: await this.git.binarySizes(project.path, base, to),
    };
  }

  /** The files the work item's changes touch now. */
  async itemFiles(itemId: string): Promise<string[]> {
    const {project, task, item} = await this.scope(itemId);
    const w = `W${item.number}`;
    const base = this.ref(project, task, w, 'base');
    if ((await this.git.resolveRef(project.path, base)) === null) return [];
    const to =
      item.worktreePath !== null && existsSync(item.worktreePath)
        ? await this.git.snapshot(
            item.worktreePath,
            this.ref(project, task, w, 'now'),
          )
        : await this.latest(project, task, w);
    return to === null ? [] : this.git.changedBetween(project.path, base, to);
  }

  /** The latest snapshot kept of a folder, or `null` if there is none. */
  private async latest(
    project: ProjectRecord,
    task: TaskRecord,
    owner: string,
  ): Promise<string | null> {
    const prefix = `${this.prefix(project, task)}${owner}/`;
    const refs = await this.git.listRefs(project.path, prefix);
    const snaps = refs.filter(r => r.startsWith(`${prefix}snap/`)).sort();
    const last = snaps.at(-1) ?? `${prefix}now`;
    return this.git.resolveRef(project.path, last);
  }

  /**
   * `all` without the changes from `baseRef` to `sentRef`, as a commit: what
   * the combined folder would be if the work item had never sent anything.
   * Falls back to `all` when they can't be taken out cleanly.
   */
  private async withoutChanges(
    project: ProjectRecord,
    all: string,
    baseRef: string,
    sentRef: string,
  ): Promise<string> {
    const patch = await this.git.patch(project.path, baseRef, sentRef);
    return (
      (await this.git.applyToCommit(project.path, all, patch, {
        reverse: true,
      })) ?? all
    );
  }

  private async copyEnv(project: ProjectRecord, to: string): Promise<void> {
    for (const file of await this.git.ignoredEnvFiles(project.path)) {
      const target = join(to, file);
      await mkdir(dirname(target), {recursive: true});
      await copyFile(join(project.path, file), target);
    }
  }

  private folders(
    project: ProjectRecord,
    task: TaskRecord,
    item: WorkItemRecord,
  ): {combined: string; folder: string} {
    if (task.worktreePath === null || !existsSync(task.worktreePath)) {
      throw new NoWorktreeError(keyOf(project, task));
    }
    if (item.worktreePath === null || !existsSync(item.worktreePath)) {
      throw new NoWorktreeError(`W${item.number}`);
    }
    return {combined: task.worktreePath, folder: item.worktreePath};
  }

  private prefix(project: ProjectRecord, task: TaskRecord): string {
    return `refs/tukod/${keyOf(project, task)}/`;
  }

  private ref(
    project: ProjectRecord,
    task: TaskRecord,
    owner: string,
    name: string,
  ): string {
    return `${this.prefix(project, task)}${owner}/${name}`;
  }

  private async scope(itemId: string): Promise<{
    project: ProjectRecord;
    task: TaskRecord;
    item: WorkItemRecord;
  }> {
    const item = await this.workItemRepository.getWorkItem(itemId);
    if (item === null) throw new Error('The work item is gone.');
    const task = await this.task(item.taskId);
    return {project: await this.project(task.projectId), task, item};
  }

  private async task(id: string): Promise<TaskRecord> {
    const task = await this.taskRepository.getTask(id);
    if (task === null) throw new TaskNotFoundError(id);
    return task;
  }

  private async project(id: string): Promise<ProjectRecord> {
    const project = await this.projectRepository.getProject(id);
    if (project === null) throw new ProjectNotFoundError(id);
    return project;
  }
}

/** Everything in a task's combined folder happens one thing at a time. */
export const combinedLock = (taskId: string) => `combined:${taskId}`;

function keyOf(project: ProjectRecord, task: TaskRecord): string {
  return `${project.key}-${task.number}`;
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
