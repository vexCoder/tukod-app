import type {
  ColumnRecord,
  ProjectRepository,
  TaskRecord,
} from '@tukod/infra-db';
import {ProjectNotFoundError} from '../projects/project.errors';
import type {WorkflowService} from '../workflows/workflow.service';

/**
 * Where a task is, by the kind of column it's in: not started is planning,
 * started is in progress, and done is done; or it is cancelled, or archived.
 */
export type TaskStatus =
  | 'planning'
  | 'in_progress'
  | 'done'
  | 'archived'
  | 'cancelled';

/** A task as it is saved, named by its key, and where it is. */
export type TaskState = TaskRecord & {
  /** The project's key and the task's number, like TUK-12. */
  key: string;
  status: TaskStatus;
};

/** The project's tasks with their keys, and where each one is. */
export async function taskStates(
  {
    projectRepository,
    workflowService,
  }: {
    projectRepository: Pick<ProjectRepository, 'getProject'>;
    workflowService: Pick<WorkflowService, 'columnsOf'>;
  },
  projectId: string,
  tasks: readonly TaskRecord[],
): Promise<TaskState[]> {
  const project = await projectRepository.getProject(projectId);
  if (project === null) throw new ProjectNotFoundError(projectId);
  const columns = await workflowService.columnsOf(projectId);
  const category = new Map(columns.map(c => [c.id, c.category]));
  return tasks.map(task => ({
    ...task,
    key: keyOf(project.key, task),
    status: statusOf(task, category.get(task.columnId ?? '') ?? 'unstarted'),
  }));
}

export function keyOf(
  projectKey: string,
  task: Pick<TaskRecord, 'number'>,
): string {
  return `${projectKey}-${task.number}`;
}

function statusOf(
  task: TaskRecord,
  category: ColumnRecord['category'],
): TaskStatus {
  if (task.archivedAt !== null) return 'archived';
  if (task.cancelledAt !== null) return 'cancelled';
  if (category === 'done') return 'done';
  return category === 'started' ? 'in_progress' : 'planning';
}
