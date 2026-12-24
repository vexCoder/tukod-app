import type {
  LabelRepository,
  ProjectRepository,
  TaskNeed,
  TaskRepository,
  WorkItemRepository,
} from '@tukod/infra-db';
import type {WorkflowService} from '../workflows/workflow.service';
import {relatedTo} from './links';
import {
  NeedsItselfError,
  TaskNotFoundError,
  WaitsForItError,
} from './task.errors';
import {type TaskState, taskStates} from './task-state';

export interface TaskLinkServiceDeps {
  projectRepository: Pick<ProjectRepository, 'getProject'>;
  taskRepository: Pick<
    TaskRepository,
    'getTask' | 'listTasksByProject' | 'listNeedsByProject' | 'setNeeds'
  >;
  workItemRepository: Pick<WorkItemRepository, 'listTaskLabelsByProject'>;
  labelRepository: Pick<LabelRepository, 'listLabelsByProject'>;
  workflowService: Pick<WorkflowService, 'columnsOf'>;
}

/** Another task of the project, as a link to it says it. */
export type LinkedTask = Pick<
  TaskState,
  'id' | 'key' | 'title' | 'status' | 'columnId'
>;

/** What a task has to do with the others. A task is only in one of them. */
export interface TaskLinks {
  /** Those that must be done before it, in the order given. */
  needs: LinkedTask[];
  /** Those it must be done before, by number. */
  waitedBy: LinkedTask[];
  /** Those tukod found, the strongest first, each with why. */
  related: Array<LinkedTask & {why: string}>;
}

/** Which tasks need which, and which have to do with each other. */
export class TaskLinkService {
  private readonly deps: TaskLinkServiceDeps;

  constructor({
    projectRepository,
    taskRepository,
    workItemRepository,
    labelRepository,
    workflowService,
  }: TaskLinkServiceDeps) {
    this.deps = {
      projectRepository,
      taskRepository,
      workItemRepository,
      labelRepository,
      workflowService,
    };
  }

  async linksOf(taskId: string): Promise<TaskLinks> {
    const {taskRepository, workItemRepository, labelRepository} = this.deps;
    const {projectId} = await this.task(taskId);
    const [tasks, needs, taskLabels, labels] = await Promise.all([
      taskRepository
        .listTasksByProject(projectId)
        .then(records => taskStates(this.deps, projectId, records)),
      taskRepository.listNeedsByProject(projectId),
      workItemRepository.listTaskLabelsByProject(projectId),
      labelRepository.listLabelsByProject(projectId),
    ]);
    const named = new Map(labels.map(label => [label.id, label.name]));
    const byId = new Map(tasks.map(task => [task.id, task]));
    const linked = (id: string): LinkedTask[] => {
      const task = byId.get(id);
      if (!task) return [];
      const {key, title, status, columnId} = task;
      return [{id, key, title, status, columnId}];
    };
    const first = needs.filter(n => n.taskId === taskId).map(n => n.needsId);
    const after = needs.filter(n => n.needsId === taskId).map(n => n.taskId);
    const relatable = tasks.map(task => ({
      ...task,
      labels: taskLabels
        .filter(l => l.taskId === task.id)
        .flatMap(l => named.get(l.labelId) ?? []),
    }));
    const self = relatable.find(task => task.id === taskId);
    return {
      needs: first.flatMap(linked),
      waitedBy: after.flatMap(linked),
      related: (self ? relatedTo(self, relatable) : [])
        .filter(({id}) => !first.includes(id) && !after.includes(id))
        .flatMap(({id, why}) => linked(id).map(task => ({...task, why}))),
    };
  }

  /**
   * Refuses what a task can't need: one that isn't the project's, itself, or
   * one that waits for it, however many tasks are between them. `taskId` is
   * `null` for a task that isn't made yet.
   */
  async checkNeeds(
    projectId: string,
    taskId: string | null,
    needsIds: readonly string[],
  ): Promise<void> {
    if (needsIds.length === 0) return;
    const {taskRepository} = this.deps;
    const tasks = await taskStates(
      this.deps,
      projectId,
      await taskRepository.listTasksByProject(projectId),
    );
    const all = await taskRepository.listNeedsByProject(projectId);
    for (const id of needsIds) {
      const needed = tasks.find(task => task.id === id);
      if (!needed) throw new TaskNotFoundError(id);
      if (id === taskId) throw new NeedsItselfError();
      if (taskId !== null && waitsFor(id, taskId, all)) {
        throw new WaitsForItError(needed.key);
      }
    }
  }

  /** What the task needs done first, by id: they replace the ones it had. */
  async setNeeds(taskId: string, needsIds: readonly string[]): Promise<void> {
    const {projectId} = await this.task(taskId);
    const ids = [...new Set(needsIds)];
    await this.checkNeeds(projectId, taskId, ids);
    await this.deps.taskRepository.setNeeds(taskId, ids);
  }

  private async task(id: string) {
    const task = await this.deps.taskRepository.getTask(id);
    if (task === null) throw new TaskNotFoundError(id);
    return task;
  }
}

/** Whether the task waits for the other, straight or through others. */
function waitsFor(
  taskId: string,
  otherId: string,
  needs: readonly TaskNeed[],
): boolean {
  const seen = new Set<string>();
  const next = [taskId];
  while (next.length > 0) {
    const id = next.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const need of needs) {
      if (need.taskId !== id) continue;
      if (need.needsId === otherId) return true;
      next.push(need.needsId);
    }
  }
  return false;
}
