import type {
  ColumnRecord,
  PickedBy,
  ProjectRecord,
  ProjectRepository,
  ScopeRow,
  TaskCleaning,
  TaskRecord,
  TaskRepository,
  TaskType,
} from '@tukod/infra-db';
import {FolderInUseError, type Git} from '@tukod/infra-git';
import type {BoardEvents} from '../boards/board-events';
import type {GraphRunner} from '../boards/graph-runner';
import type {ScratchService} from '../files/scratch.service';
import type {SentFileService} from '../files/sent-file.service';
import type {Locks} from '../boards/locks';
import type {
  TaskFilesInput,
  TaskFilesService,
} from '../files/task-files.service';
import {ProjectNotFoundError} from '../projects/project.errors';
import type {SessionService} from '../sessions/session.service';
import type {WorkflowService} from '../workflows/workflow.service';
import {scopeRows, type ScopeRowInput} from './scope';
import {
  BlankTaskTitleError,
  NoBaseBranchError,
  TaskNotFoundError,
} from './task.errors';
import type {TaskLinkService} from './task-link.service';
import {keyOf, type TaskState, taskStates} from './task-state';
import type {WorktreeService} from './worktree.service';

export interface TaskServiceDeps {
  projectRepository: ProjectRepository;
  taskRepository: TaskRepository;
  workflowService: WorkflowService;
  worktreeService: WorktreeService;
  taskFilesService: Pick<TaskFilesService, 'picksFor'>;
  taskLinkService: Pick<TaskLinkService, 'checkNeeds' | 'setNeeds'>;
  graphRunner: GraphRunner;
  sessionService: Pick<SessionService, 'checkHeld'>;
  boardEvents: BoardEvents;
  git: Git;
  locks: Locks;
  sentFileService: Pick<SentFileService, 'forgetFiles'>;
  scratchService: Pick<ScratchService, 'removeFolder'>;
}

/** A task's key: the project's key, a dash, and the task's number. */
const KEY = /^([A-Z][A-Z0-9]*)-([1-9][0-9]*)$/;

/** The kinds of change a task can be, as its branches name them. */
export const TASK_TYPES = [
  'feat',
  'fix',
  'chore',
  'docs',
  'refactor',
  'test',
] as const satisfies readonly TaskType[];

export interface TaskInput {
  title: string;
  /** What kind of change it is. */
  type: TaskType;
  overview?: string;
  /** Every place it changes: they replace the ones it has. */
  scope?: readonly ScopeRowInput[];
  leftOut?: string;
  /** The tasks that must be done first, by id: they replace the ones it has. */
  needs?: readonly string[];
}

export interface NewTaskInput extends TaskInput, TaskFilesInput {
  /**
   * The branch its folder starts from, as the project's rules say; the
   * project's usual one when left out.
   */
  from?: string;
}

export type TaskEdit = Partial<TaskInput>;

/**
 * A project's tasks: each one a dev plan, and a card on the project's board.
 * Each has a folder of its own, made with it: a copy of the project's repo
 * at the tip of the branch it starts from, on no branch, where its agents do
 * its work items. The folder goes when the task is archived or deleted; its
 * branches stay. Branches, commits and merges are the agents' business.
 */
export class TaskService {
  private readonly projectRepository: ProjectRepository;
  private readonly taskRepository: TaskRepository;
  private readonly workflowService: WorkflowService;
  private readonly worktreeService: WorktreeService;
  private readonly taskFilesService: Pick<TaskFilesService, 'picksFor'>;
  private readonly taskLinkService: Pick<
    TaskLinkService,
    'checkNeeds' | 'setNeeds'
  >;
  private readonly graphRunner: GraphRunner;
  private readonly sessionService: Pick<SessionService, 'checkHeld'>;
  private readonly boardEvents: BoardEvents;
  private readonly git: Git;
  private readonly locks: Locks;
  private readonly sentFileService: Pick<SentFileService, 'forgetFiles'>;
  private readonly scratchService: Pick<ScratchService, 'removeFolder'>;

  constructor({
    projectRepository,
    taskRepository,
    workflowService,
    worktreeService,
    taskFilesService,
    taskLinkService,
    graphRunner,
    sessionService,
    boardEvents,
    git,
    locks,
    sentFileService,
    scratchService,
  }: TaskServiceDeps) {
    this.projectRepository = projectRepository;
    this.taskRepository = taskRepository;
    this.workflowService = workflowService;
    this.worktreeService = worktreeService;
    this.taskFilesService = taskFilesService;
    this.taskLinkService = taskLinkService;
    this.graphRunner = graphRunner;
    this.sessionService = sessionService;
    this.boardEvents = boardEvents;
    this.git = git;
    this.locks = locks;
    this.sentFileService = sentFileService;
    this.scratchService = scratchService;
  }

  /**
   * Makes the task and its folder, from the branch it is given (the
   * project's usual one without), in the board's first column that isn't
   * started; in none, if the project has no workflow. If the folder can't be
   * made, neither is the task. `by` says who picked its env and files.
   */
  async createTask(
    projectId: string,
    input: NewTaskInput,
    by: PickedBy = {kind: 'person'},
  ): Promise<TaskState> {
    const title = taskTitle(input.title);
    const scope = scopeRows(input.scope ?? []);
    const project = await this.project(projectId);
    const branches = await this.git.listBranches(project.path);
    const from = input.from?.trim() || project.baseBranch;
    if (!branches.includes(from)) {
      throw new NoBaseBranchError(from);
    }
    const needs = input.needs ?? [];
    await this.taskLinkService.checkNeeds(projectId, null, needs);
    const picks = await this.taskFilesService.picksFor(projectId, input, by);
    const task = await this.taskRepository.createTask({
      projectId,
      title,
      overview: input.overview?.trim() ?? '',
      scope,
      leftOut: input.leftOut?.trim() ?? '',
      type: input.type,
      fromBranch: from,
      columnId: firstColumn(await this.workflowService.columnsOf(projectId)),
      ...picks,
    });
    let worktreePath: string;
    try {
      worktreePath = await this.worktreeService.makeFolder(project, task, from);
    } catch (error) {
      await this.taskRepository.deleteTask(task.id);
      throw error;
    }
    await this.taskRepository.updateTask(task.id, {worktreePath});
    if (needs.length > 0) await this.taskLinkService.setNeeds(task.id, needs);
    this.boardEvents.changed(task.id);
    await this.graphRunner.fire(task.id, 'task_created', {});
    // A chain of On task created may have moved it.
    return (
      (await this.getTask(task.id)) ?? {
        ...task,
        worktreePath,
        key: keyOf(project.key, task),
        status: 'planning',
      }
    );
  }

  async getTask(id: string): Promise<TaskState | null> {
    const task = await this.taskRepository.getTask(id);
    if (task === null) return null;
    const [state] = await this.statesOf(task.projectId, [task]);
    return state ?? null;
  }

  /**
   * The project's task with this key, like TUK-12. `null` if the key isn't
   * one, isn't the project's, or names no task.
   */
  async getTaskByKey(
    projectId: string,
    key: string,
  ): Promise<TaskState | null> {
    const [, projectKey, number] = KEY.exec(key) ?? [];
    if (projectKey === undefined || number === undefined) return null;
    const project = await this.projectRepository.getProject(projectId);
    if (project?.key !== projectKey) return null;
    const task = await this.taskRepository.getTaskByNumber(
      projectId,
      Number(number),
    );
    if (task === null) return null;
    const [state] = await this.statesOf(projectId, [task]);
    return state ?? null;
  }

  /** By number, which is the order they were made in. */
  async listTasks(projectId: string): Promise<TaskState[]> {
    const tasks = await this.taskRepository.listTasksByProject(projectId);
    if (tasks.length === 0) return [];
    return this.statesOf(projectId, tasks);
  }

  /** Changes what is given. A title can't be made blank, nor two tasks wait for each other. */
  async updateTask(id: string, edit: TaskEdit): Promise<void> {
    const scope = edit.scope && scopeRows(edit.scope, await this.scopeOf(id));
    const changes = {
      ...(edit.title !== undefined && {title: taskTitle(edit.title)}),
      ...(edit.overview !== undefined && {overview: edit.overview.trim()}),
      ...(scope !== undefined && {scope}),
      ...(edit.leftOut !== undefined && {leftOut: edit.leftOut.trim()}),
      ...(edit.type !== undefined && {type: edit.type}),
    };
    // First, as they can be refused: then nothing is changed.
    if (edit.needs !== undefined) {
      await this.taskLinkService.setNeeds(id, edit.needs);
    }
    if (!(await this.taskRepository.updateTask(id, changes))) {
      throw new TaskNotFoundError(id);
    }
    this.boardEvents.changed(id);
  }

  /** The rows its scope has now. */
  private async scopeOf(id: string): Promise<ScopeRow[]> {
    const task = await this.taskRepository.getTask(id);
    if (task === null) throw new TaskNotFoundError(id);
    return task.scope;
  }

  /**
   * Drops the task, and stops its agents. It is kept, with its folder, and
   * can be restored. An archived one is over, and stays as it is.
   */
  async cancelTask(id: string): Promise<void> {
    const task = await this.taskRepository.getTask(id);
    if (task === null) throw new TaskNotFoundError(id);
    if (task.cancelledAt !== null || isGoing(task)) return;
    await this.graphRunner.halt(id);
    await this.taskRepository.updateTask(id, {cancelledAt: new Date()});
    this.boardEvents.changed(id);
    this.over();
  }

  /** Takes up a cancelled task again, from the board's first column. */
  async restoreTask(id: string): Promise<void> {
    const task = await this.taskRepository.getTask(id);
    if (task === null) throw new TaskNotFoundError(id);
    if (task.cancelledAt === null || isGoing(task)) return;
    await this.taskRepository.updateTask(id, {
      cancelledAt: null,
      columnId: firstColumn(
        await this.workflowService.columnsOf(task.projectId),
      ),
    });
    this.boardEvents.changed(id);
  }

  /**
   * Takes the task off the board, keeping its history: ends its agents, and
   * removes its folder, changes and all. Its snapshots stay, so its diff
   * still shows, and so do its branches. See `clean`.
   */
  async archiveTask(id: string): Promise<void> {
    await this.clean(id, 'archive');
  }

  /**
   * Deletes the task with everything in it: ends its agents, and removes its
   * folder, changes and all, its snapshots, and its agents' scratch folder. Its branches stay. See
   * `clean`.
   */
  async deleteTask(id: string): Promise<void> {
    await this.clean(id, 'delete');
  }

  /**
   * Archives or deletes the task, one step after another. Each step first
   * looks whether it is done, so it can be run again from wherever it was
   * cut short, as when tukod was closed. The task says what is going on as it
   * runs, and why, if it can't be finished: then it stays, open.
   */
  async clean(id: string, kind: TaskCleaning['kind']): Promise<void> {
    await this.locks.run(cleanLock(id), async () => {
      const task = await this.taskRepository.getTask(id);
      if (task === null) throw new TaskNotFoundError(id);
      if (kind === 'archive' && task.archivedAt !== null) return;
      const say = async (error: string | null) => {
        await this.taskRepository.updateTask(id, {cleaning: {kind, error}});
        this.boardEvents.changed(id);
      };
      await say(null);
      try {
        await this.graphRunner.endAgents(id);
        await this.worktreeService.removeFolder(id, {
          forget: kind === 'delete',
        });
        if (kind === 'delete') {
          const {key} = await this.project(task.projectId);
          await this.scratchService.removeFolder(keyOf(key, task));
          await this.sentFileService.forgetFiles(id);
          await this.taskRepository.deleteTask(id);
        } else {
          await this.graphRunner.archived(id);
          await this.taskRepository.updateTask(id, {
            archivedAt: new Date(),
            cleaning: null,
          });
        }
        this.boardEvents.changed(id);
        this.over();
      } catch (error) {
        await say(cleaningError(error));
        throw error;
      }
    });
  }

  /** A chat's questions on a task that is over wait for no one: what waited for them goes on. */
  private over(): void {
    this.sessionService.checkHeld();
  }

  private async project(id: string): Promise<ProjectRecord> {
    const project = await this.projectRepository.getProject(id);
    if (project === null) throw new ProjectNotFoundError(id);
    return project;
  }

  /** The project's tasks with their keys, and where each one is. */
  private statesOf(
    projectId: string,
    tasks: TaskRecord[],
  ): Promise<TaskState[]> {
    return taskStates(
      {
        projectRepository: this.projectRepository,
        workflowService: this.workflowService,
      },
      projectId,
      tasks,
    );
  }
}

/** A task is archived or deleted once, however many times it's asked for. */
const cleanLock = (taskId: string) => `clean:${taskId}`;

/** It is archived, or on its way off the board. */
function isGoing({archivedAt, cleaning}: TaskRecord): boolean {
  return archivedAt !== null || (cleaning !== null && cleaning.error === null);
}

/** Why a task couldn't be archived or deleted, for the person. */
function cleaningError(error: unknown): string {
  if (error instanceof FolderInUseError) {
    return `A program is still using its folder, ${error.path}. It may be a server an agent left running there.`;
  }
  return error instanceof Error ? error.message : String(error);
}

/** Where new tasks go: the first column that isn't started, or the first. */
function firstColumn(columns: ColumnRecord[]): string | null {
  const first =
    columns.find(column => column.category === 'unstarted') ?? columns[0];
  return first?.id ?? null;
}

function taskTitle(title: string): string {
  const trimmed = title.trim();
  if (trimmed === '') throw new BlankTaskTitleError();
  return trimmed;
}
