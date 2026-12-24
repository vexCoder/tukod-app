import type {
  GoalRepository,
  MilestoneRepository,
  LabelRepository,
  TaskRecord,
  TaskRepository,
  WorkItemChanges,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import type {BoardEvents} from '../boards/board-events';
import {LabelNotFoundError} from '../projects/label.errors';
import {GoalNotFoundError} from './goal.errors';
import {MilestoneNotFoundError} from './milestone.errors';
import {TaskNotFoundError} from './task.errors';
import {
  BlankWorkItemTitleError,
  WorkItemActiveError,
  WorkItemNotFoundError,
} from './work-item.errors';

export interface WorkItemServiceDeps {
  taskRepository: TaskRepository;
  workItemRepository: WorkItemRepository;
  milestoneRepository: MilestoneRepository;
  goalRepository: GoalRepository;
  labelRepository: LabelRepository;
  boardEvents: BoardEvents;
}

export interface WorkItemInput {
  title: string;
  description?: string;
  /** The task's milestone, by number. `null` for none. */
  milestone?: number | null;
  /** The task's goals it serves, by number. */
  goals?: number[];
  /** The project's labels it is about. */
  labelIds?: string[];
}

/** What is given changes; links given replace the ones it had. */
export type WorkItemEdit = Partial<WorkItemInput>;

/**
 * A task's work items, numbered W1, W2, … in the order they are done, one at
 * a time, in the task's folder. Questions are the task's: a work item is
 * linked only to the ones asked while it was done. Whoever watches the board
 * hears of each change.
 */
export class WorkItemService {
  private readonly taskRepository: TaskRepository;
  private readonly workItemRepository: WorkItemRepository;
  private readonly milestoneRepository: MilestoneRepository;
  private readonly goalRepository: GoalRepository;
  private readonly labelRepository: LabelRepository;
  private readonly boardEvents: BoardEvents;

  constructor({
    taskRepository,
    workItemRepository,
    milestoneRepository,
    goalRepository,
    labelRepository,
    boardEvents,
  }: WorkItemServiceDeps) {
    this.taskRepository = taskRepository;
    this.workItemRepository = workItemRepository;
    this.milestoneRepository = milestoneRepository;
    this.goalRepository = goalRepository;
    this.labelRepository = labelRepository;
    this.boardEvents = boardEvents;
  }

  /** By number. */
  listWorkItems(taskId: string): Promise<WorkItemRecord[]> {
    return this.workItemRepository.listWorkItemsByTask(taskId);
  }

  /** The task's work item with this number. */
  getWorkItem(taskId: string, number: number): Promise<WorkItemRecord> {
    return this.item(taskId, number);
  }

  /** A work item by its id; `null` if it's gone. */
  getWorkItemById(id: string): Promise<WorkItemRecord | null> {
    return this.workItemRepository.getWorkItem(id);
  }

  /** Adds it after the task's last work item, to be done after them all. */
  async addWorkItem(
    taskId: string,
    input: WorkItemInput,
  ): Promise<WorkItemRecord> {
    const title = itemTitle(input.title);
    const task = await this.task(taskId);
    const links = await this.links(task, input);
    const item = await this.workItemRepository.createWorkItem({
      taskId,
      title,
      description: input.description?.trim() ?? '',
      milestoneId: links.milestoneId ?? null,
      goalIds: links.goalIds ?? [],
      labelIds: links.labelIds ?? [],
    });
    this.boardEvents.changed(taskId);
    return item;
  }

  async updateWorkItem(
    taskId: string,
    number: number,
    edit: WorkItemEdit,
  ): Promise<void> {
    const task = await this.task(taskId);
    const item = await this.item(taskId, number);
    const changes: WorkItemChanges = {
      ...(edit.title !== undefined && {title: itemTitle(edit.title)}),
      ...(edit.description !== undefined && {
        description: edit.description.trim(),
      }),
      ...(await this.links(task, edit)),
    };
    await this.workItemRepository.updateWorkItem(item.id, changes);
    this.boardEvents.changed(taskId);
  }

  /**
   * Removes it. What it changed stays in the task's folder, as no one's. One
   * being done now can't go.
   */
  async removeWorkItem(taskId: string, number: number): Promise<void> {
    const item = await this.item(taskId, number);
    if (item.status === 'active') throw new WorkItemActiveError(number);
    await this.workItemRepository.deleteWorkItem(item.id);
    this.boardEvents.changed(taskId);
  }

  private async task(taskId: string): Promise<TaskRecord> {
    const task = await this.taskRepository.getTask(taskId);
    if (task === null) throw new TaskNotFoundError(taskId);
    return task;
  }

  private async item(taskId: string, number: number): Promise<WorkItemRecord> {
    const item = await this.workItemRepository.getWorkItemByNumber(
      taskId,
      number,
    );
    if (item === null) throw new WorkItemNotFoundError(number);
    return item;
  }

  /** The links given, as ids, each checked to be the task's or its project's. */
  private async links(
    task: TaskRecord,
    input: WorkItemEdit,
  ): Promise<Pick<WorkItemChanges, 'milestoneId' | 'goalIds' | 'labelIds'>> {
    const links: Pick<WorkItemChanges, 'milestoneId' | 'goalIds' | 'labelIds'> =
      {};
    if (input.milestone !== undefined) {
      links.milestoneId = null;
      if (input.milestone !== null) {
        const milestone = await this.milestoneRepository.getMilestoneByNumber(
          task.id,
          input.milestone,
        );
        if (milestone === null) {
          throw new MilestoneNotFoundError(input.milestone);
        }
        links.milestoneId = milestone.id;
      }
    }
    if (input.goals !== undefined) {
      links.goalIds = [];
      for (const number of unique(input.goals)) {
        const goal = await this.goalRepository.getGoalByNumber(task.id, number);
        if (goal === null) throw new GoalNotFoundError(number);
        links.goalIds.push(goal.id);
      }
    }
    if (input.labelIds !== undefined) {
      links.labelIds = unique(input.labelIds);
      for (const labelId of links.labelIds) {
        const label = await this.labelRepository.getLabel(labelId);
        if (label?.projectId !== task.projectId) {
          throw new LabelNotFoundError(labelId);
        }
      }
    }
    return links;
  }
}

function itemTitle(title: string): string {
  const trimmed = title.trim();
  if (trimmed === '') throw new BlankWorkItemTitleError();
  return trimmed;
}

const unique = <T>(values: T[]): T[] => [...new Set(values)];
