import type {
  ColumnRecord,
  ProjectRecord,
  ProjectRepository,
  TaskRecord,
  TaskRepository,
  TaskType,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import type {Git} from '@tukod/infra-git';
import type {GraphRunner} from '../boards/graph-runner';
import type {Locks} from '../boards/locks';
import {ProjectNotFoundError} from '../projects/project.errors';
import type {SessionService} from '../sessions/session.service';
import type {WorkflowService} from '../workflows/workflow.service';
import {
  BlankTaskTitleError,
  NoBaseBranchError,
  TaskNotFoundError,
} from './task.errors';
import type {Leftovers, WorktreeService} from './worktree.service';

export interface TaskServiceDeps {
  projectRepository: ProjectRepository;
  taskRepository: TaskRepository;
  workItemRepository: WorkItemRepository;
  workflowService: WorkflowService;
  sessionService: SessionService;
  worktreeService: WorktreeService;
  graphRunner: GraphRunner;
  git: Git;
  locks: Locks;
}

/** How approving a task went. */
export interface ApproveResult {
  approved: boolean;
  /** What would be lost: when there is some, it waits for the person to say so. */
  leftovers: Leftovers;
}

/**
 * Where a task is. Only cancelled is saved; the rest follows from its work
 * items and the kinds of column on its board they are in.
 */
export type TaskStatus =
  | 'planning'
  | 'in_progress'
  | 'done'
  | 'approved'
  | 'cancelled';

/** A task as it is saved, named by its key, and where it is. */
export type TaskState = TaskRecord & {
  /** The project's key and the task's number, like TUK-12. */
  key: string;
  status: TaskStatus;
};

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
  goal?: string;
  scope?: string;
}

export interface NewTaskInput extends TaskInput {
  /**
   * The saved workflow its board is copied from. Defaults to the first one
   * saved; with none saved, the task has no board.
   */
  workflowId?: string;
  /**
   * The branch its worktree starts from, as the project's rules say; the
   * project's usual one when left out.
   */
  from?: string;
}

export type TaskEdit = Partial<TaskInput>;

/**
 * A project's tasks: each one a dev plan, with its work items on its own
 * board. Each task has a combined folder, made with it: a copy of the
 * project's repo at the tip of the branch it starts from, on no branch,
 * where its work items' changes come together and everything runs. Its
 * folders go when the person approves it, or removes it; its branches stay.
 * Branches, commits and merges are the agents' business.
 */
export class TaskService {
  private readonly projectRepository: ProjectRepository;
  private readonly taskRepository: TaskRepository;
  private readonly workItemRepository: WorkItemRepository;
  private readonly workflowService: WorkflowService;
  private readonly sessionService: SessionService;
  private readonly worktreeService: WorktreeService;
  private readonly graphRunner: GraphRunner;
  private readonly git: Git;
  private readonly locks: Locks;
  /** Tasks just told what approving them would lose, by id. */
  private readonly toldLeftovers = new Set<string>();

  constructor({
    projectRepository,
    taskRepository,
    workItemRepository,
    workflowService,
    sessionService,
    worktreeService,
    graphRunner,
    git,
    locks,
  }: TaskServiceDeps) {
    this.projectRepository = projectRepository;
    this.taskRepository = taskRepository;
    this.workItemRepository = workItemRepository;
    this.workflowService = workflowService;
    this.sessionService = sessionService;
    this.worktreeService = worktreeService;
    this.graphRunner = graphRunner;
    this.git = git;
    this.locks = locks;
  }

  /**
   * Makes the task, its combined folder from the branch it is given (the
   * project's usual one without), and its board from the workflow it picks.
   * If the folder can't be made, neither is the task.
   */
  async createTask(projectId: string, input: NewTaskInput): Promise<TaskState> {
    const title = taskTitle(input.title);
    const project = await this.project(projectId);
    const workflow = await this.workflowService.workflowForNewTask(
      input.workflowId,
    );
    const branches = await this.git.listBranches(project.path);
    const from = input.from?.trim() || project.baseBranch;
    if (!branches.includes(from)) {
      throw new NoBaseBranchError(from);
    }
    const task = await this.taskRepository.createTask({
      projectId,
      title,
      goal: input.goal?.trim() ?? '',
      scope: input.scope?.trim() ?? '',
      type: input.type,
      fromBranch: from,
    });
    const key = keyOf(project.key, task);
    let worktreePath: string;
    try {
      worktreePath = await this.worktreeService.makeCombined(
        project,
        task,
        from,
      );
    } catch (error) {
      await this.taskRepository.deleteTask(task.id);
      throw error;
    }
    await this.taskRepository.updateTask(task.id, {worktreePath});
    if (workflow !== null) {
      await this.workflowService.makeBoard(task.id, workflow.id);
    }
    return {...task, worktreePath, key, status: 'planning'};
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

  /** Changes what is given. A title can't be made blank. */
  async updateTask(id: string, edit: TaskEdit): Promise<void> {
    const changes = {
      ...(edit.title !== undefined && {title: taskTitle(edit.title)}),
      ...(edit.goal !== undefined && {goal: edit.goal.trim()}),
      ...(edit.scope !== undefined && {scope: edit.scope.trim()}),
      ...(edit.type !== undefined && {type: edit.type}),
    };
    if (!(await this.taskRepository.updateTask(id, changes))) {
      throw new TaskNotFoundError(id);
    }
  }

  /**
   * Drops the task, and stops its agents' turns. It is kept, with its
   * worktree, and can be restored.
   */
  async cancelTask(id: string): Promise<void> {
    const task = await this.taskRepository.getTask(id);
    if (task === null) throw new TaskNotFoundError(id);
    if (task.cancelledAt !== null) return;
    await this.taskRepository.updateTask(id, {cancelledAt: new Date()});
    await this.stopAgents(id);
  }

  async restoreTask(id: string): Promise<void> {
    if (!(await this.taskRepository.updateTask(id, {cancelledAt: null}))) {
      throw new TaskNotFoundError(id);
    }
  }

  /**
   * Stops its agents' turns, removes its folders, changes and all, with the
   * snapshots its diffs came from, and deletes it with its board, questions,
   * milestones, goals and work items. Its branches stay. If the folders
   * can't be removed, the task stays.
   */
  async removeTask(id: string): Promise<void> {
    await this.locks.run(worktreeLock(id), async () => {
      const task = await this.taskRepository.getTask(id);
      if (task === null) throw new TaskNotFoundError(id);
      await this.stopAgents(id);
      await this.worktreeService.removeAll(id, {forget: true});
      await this.taskRepository.deleteTask(id);
    });
  }

  /**
   * The person approves the task. The workflow's End chains run, and once
   * its agents are done, what would be lost is looked for: changes in the
   * combined folder the project's folder doesn't have, commits no branch
   * has, and changes in work items' folders never sent. If there is any, it
   * isn't approved yet, and says what; approving again with `anyway`
   * approves it all the same, without running End a second time. With
   * `anyway` at once, End runs and nothing is looked for. Approved, its
   * agents stop and its folders go; its snapshots stay, so its diffs still
   * show.
   */
  async approveTask(
    id: string,
    {anyway = false}: {anyway?: boolean} = {},
  ): Promise<ApproveResult> {
    const task = await this.taskRepository.getTask(id);
    if (task === null) throw new TaskNotFoundError(id);
    const none = {uncommitted: [], commitsOnNoBranch: 0, unsent: []};
    if (task.approvedAt !== null) return {approved: true, leftovers: none};
    // "Anyway" right after being told what would be lost is the same
    // approval going on: End has run for it already.
    const goingOn = anyway && this.toldLeftovers.has(id);
    this.toldLeftovers.delete(id);
    if (!goingOn) {
      await this.graphRunner.fire(id, 'end', {item: null});
      await this.idle(id);
    }
    if (!anyway) {
      const leftovers = await this.worktreeService.leftovers(id);
      const any =
        leftovers.uncommitted.length > 0 ||
        leftovers.commitsOnNoBranch > 0 ||
        leftovers.unsent.length > 0;
      if (any) {
        this.toldLeftovers.add(id);
        return {approved: false, leftovers};
      }
    }
    await this.locks.run(worktreeLock(id), async () => {
      await this.stopAgents(id);
      await this.worktreeService.removeAll(id, {forget: false});
      await this.taskRepository.updateTask(id, {approvedAt: new Date()});
    });
    return {approved: true, leftovers: none};
  }

  /** Waits until none of the task's agents is on a turn. */
  private async idle(taskId: string): Promise<void> {
    const sessions = await this.sessionService.listTaskSessions(taskId);
    await Promise.all(sessions.map(s => this.sessionService.afterTurn(s.id)));
  }

  /** Stops the turns of the task's agents. */
  private async stopAgents(taskId: string): Promise<void> {
    const sessions = await this.sessionService.listTaskSessions(taskId);
    await Promise.all(sessions.map(s => this.sessionService.stop(s.id)));
  }

  private async project(id: string): Promise<ProjectRecord> {
    const project = await this.projectRepository.getProject(id);
    if (project === null) throw new ProjectNotFoundError(id);
    return project;
  }

  /** The project's tasks with their keys, and where each one is. */
  private async statesOf(
    projectId: string,
    tasks: TaskRecord[],
  ): Promise<TaskState[]> {
    const project = await this.projectRepository.getProject(projectId);
    if (project === null) throw new ProjectNotFoundError(projectId);
    return Promise.all(
      tasks.map(async task => {
        const items = await this.workItemRepository.listWorkItemsByTask(
          task.id,
        );
        const columns = await this.workflowService.listBoardColumns(task.id);
        return {
          ...task,
          key: keyOf(project.key, task),
          status: statusOf(task, items, columns),
        };
      }),
    );
  }
}

function keyOf(projectKey: string, task: TaskRecord): string {
  return `${projectKey}-${task.number}`;
}

/** A task's worktree is removed, and the task deleted, one at a time. */
const worktreeLock = (taskId: string) => `worktree:${taskId}`;

function taskTitle(title: string): string {
  const trimmed = title.trim();
  if (trimmed === '') throw new BlankTaskTitleError();
  return trimmed;
}

/**
 * Cancelled if it was dropped, approved once the person approved it.
 * Otherwise: done once every work item is in a done column, in progress
 * once any is in a started or done column, and planning before that. A task
 * with no work items is planning, and so is a work item in no column.
 */
function statusOf(
  task: TaskRecord,
  items: WorkItemRecord[],
  columns: ColumnRecord[],
): TaskStatus {
  if (task.cancelledAt !== null) return 'cancelled';
  if (task.approvedAt !== null) return 'approved';
  if (items.length === 0) return 'planning';
  const category = new Map(columns.map(c => [c.id, c.category]));
  const categoryOf = (item: WorkItemRecord) =>
    item.columnId === null ? 'unstarted' : category.get(item.columnId);
  if (items.every(item => categoryOf(item) === 'done')) return 'done';
  const started = (item: WorkItemRecord) =>
    categoryOf(item) === 'started' || categoryOf(item) === 'done';
  return items.some(started) ? 'in_progress' : 'planning';
}
