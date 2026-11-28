import type {
  ColumnRecord,
  ProjectRepository,
  TaskRecord,
  TaskRepository,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import {ProjectNotFoundError} from '../projects/project.errors';
import type {ColumnService} from './column.service';
import {BlankTaskTitleError, TaskNotFoundError} from './task.errors';

export interface TaskServiceDeps {
  projectRepository: ProjectRepository;
  taskRepository: TaskRepository;
  workItemRepository: WorkItemRepository;
  columnService: ColumnService;
}

/**
 * Where a task is. Only cancelled is saved; the rest follows from its work
 * items and the board's columns.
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

export interface TaskInput {
  title: string;
  goal?: string;
  scope?: string;
}

export type TaskEdit = Partial<TaskInput>;

/** A project's tasks: each one a dev plan, with its work items. */
export class TaskService {
  private readonly projectRepository: ProjectRepository;
  private readonly taskRepository: TaskRepository;
  private readonly workItemRepository: WorkItemRepository;
  private readonly columnService: ColumnService;

  constructor({
    projectRepository,
    taskRepository,
    workItemRepository,
    columnService,
  }: TaskServiceDeps) {
    this.projectRepository = projectRepository;
    this.taskRepository = taskRepository;
    this.workItemRepository = workItemRepository;
    this.columnService = columnService;
  }

  async createTask(projectId: string, input: TaskInput): Promise<TaskState> {
    const title = taskTitle(input.title);
    const project = await this.projectRepository.getProject(projectId);
    if (project === null) throw new ProjectNotFoundError(projectId);
    const task = await this.taskRepository.createTask({
      projectId,
      title,
      goal: input.goal?.trim() ?? '',
      scope: input.scope?.trim() ?? '',
    });
    return {...task, key: keyOf(project.key, task), status: 'planning'};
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
    };
    if (!(await this.taskRepository.updateTask(id, changes))) {
      throw new TaskNotFoundError(id);
    }
  }

  /** Drops the task. It is kept, and can be restored. */
  async cancelTask(id: string): Promise<void> {
    const task = await this.taskRepository.getTask(id);
    if (task === null) throw new TaskNotFoundError(id);
    if (task.cancelledAt !== null) return;
    await this.taskRepository.updateTask(id, {cancelledAt: new Date()});
  }

  async restoreTask(id: string): Promise<void> {
    if (!(await this.taskRepository.updateTask(id, {cancelledAt: null}))) {
      throw new TaskNotFoundError(id);
    }
  }

  /** Deletes it, with its questions, milestones, goals and work items. */
  async removeTask(id: string): Promise<void> {
    if (!(await this.taskRepository.deleteTask(id))) {
      throw new TaskNotFoundError(id);
    }
  }

  /** The project's tasks with their keys, and where each one is. */
  private async statesOf(
    projectId: string,
    tasks: TaskRecord[],
  ): Promise<TaskState[]> {
    const project = await this.projectRepository.getProject(projectId);
    if (project === null) throw new ProjectNotFoundError(projectId);
    const columns = await this.columnService.listColumns(projectId);
    return Promise.all(
      tasks.map(async task => {
        const items = await this.workItemRepository.listWorkItemsByTask(
          task.id,
        );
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

function taskTitle(title: string): string {
  const trimmed = title.trim();
  if (trimmed === '') throw new BlankTaskTitleError();
  return trimmed;
}

/**
 * Cancelled if it was dropped. Otherwise: approved once every work item is,
 * done once every one is in the last column, planning while none has left the
 * first, and in progress in between. A task with no work items, or on a board
 * with no columns, is planning. A work item in no column hasn't started.
 */
function statusOf(
  task: TaskRecord,
  items: WorkItemRecord[],
  columns: ColumnRecord[],
): TaskStatus {
  if (task.cancelledAt !== null) return 'cancelled';
  if (items.length === 0) return 'planning';
  if (items.every(item => item.approvedAt !== null)) return 'approved';
  const first = columns[0]?.id;
  const last = columns.at(-1)?.id;
  if (last !== undefined && items.every(item => item.columnId === last)) {
    return 'done';
  }
  const started = (item: WorkItemRecord) =>
    item.columnId !== null && item.columnId !== first;
  return items.some(started) ? 'in_progress' : 'planning';
}
