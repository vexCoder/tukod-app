import type {
  GoalRepository,
  MilestoneRepository,
  QuestionRepository,
  TagRepository,
  TaskRecord,
  TaskRepository,
  WorkItemChanges,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import {TagNotFoundError} from '../projects/tag.errors';
import {ColumnNotFoundError} from './column.errors';
import type {ColumnService} from './column.service';
import {GoalNotFoundError} from './goal.errors';
import {MilestoneNotFoundError} from './milestone.errors';
import {QuestionNotFoundError} from './question.errors';
import {TaskNotFoundError} from './task.errors';
import {
  BlankWorkItemTitleError,
  WorkItemNotFoundError,
} from './work-item.errors';

export interface WorkItemServiceDeps {
  taskRepository: TaskRepository;
  workItemRepository: WorkItemRepository;
  columnService: ColumnService;
  milestoneRepository: MilestoneRepository;
  goalRepository: GoalRepository;
  questionRepository: QuestionRepository;
  tagRepository: TagRepository;
}

export interface WorkItemInput {
  title: string;
  description?: string;
  /** The task's milestone, by number. `null` for none. */
  milestone?: number | null;
  /** The task's goals it serves, by number. */
  goals?: number[];
  /** The task's questions it waits on, by number. */
  questions?: number[];
  /** The project's tags it is about. */
  tagIds?: string[];
}

/** What is given changes; links given replace the ones it had. */
export type WorkItemEdit = Partial<WorkItemInput>;

/**
 * A task's work items, numbered W1, W2, … in the order they are done. Each one
 * is on the project's board: it starts in the first column, and is done in the
 * last. Questions it waits on are links only; they don't hold it back.
 */
export class WorkItemService {
  private readonly taskRepository: TaskRepository;
  private readonly workItemRepository: WorkItemRepository;
  private readonly columnService: ColumnService;
  private readonly milestoneRepository: MilestoneRepository;
  private readonly goalRepository: GoalRepository;
  private readonly questionRepository: QuestionRepository;
  private readonly tagRepository: TagRepository;

  constructor({
    taskRepository,
    workItemRepository,
    columnService,
    milestoneRepository,
    goalRepository,
    questionRepository,
    tagRepository,
  }: WorkItemServiceDeps) {
    this.taskRepository = taskRepository;
    this.workItemRepository = workItemRepository;
    this.columnService = columnService;
    this.milestoneRepository = milestoneRepository;
    this.goalRepository = goalRepository;
    this.questionRepository = questionRepository;
    this.tagRepository = tagRepository;
  }

  /** By number. */
  listWorkItems(taskId: string): Promise<WorkItemRecord[]> {
    return this.workItemRepository.listWorkItemsByTask(taskId);
  }

  /**
   * Adds it after the task's last work item, in the board's first column. It
   * is in no column while the board has none.
   */
  async addWorkItem(
    taskId: string,
    input: WorkItemInput,
  ): Promise<WorkItemRecord> {
    const title = itemTitle(input.title);
    const task = await this.task(taskId);
    const [first] = await this.columnService.listColumns(task.projectId);
    const links = await this.links(task, input);
    return this.workItemRepository.createWorkItem({
      taskId,
      title,
      description: input.description?.trim() ?? '',
      columnId: first?.id ?? null,
      milestoneId: links.milestoneId ?? null,
      goalIds: links.goalIds ?? [],
      questionIds: links.questionIds ?? [],
      tagIds: links.tagIds ?? [],
    });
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
  }

  /** Puts it in another column of the project's board. */
  async moveWorkItem(
    taskId: string,
    number: number,
    columnId: string,
  ): Promise<void> {
    const task = await this.task(taskId);
    const item = await this.item(taskId, number);
    const columns = await this.columnService.listColumns(task.projectId);
    if (!columns.some(column => column.id === columnId)) {
      throw new ColumnNotFoundError(columnId);
    }
    await this.workItemRepository.updateWorkItem(item.id, {columnId});
  }

  /** Approving it again keeps when it was first approved. */
  async approveWorkItem(taskId: string, number: number): Promise<void> {
    const item = await this.item(taskId, number);
    if (item.approvedAt !== null) return;
    await this.workItemRepository.updateWorkItem(item.id, {
      approvedAt: new Date(),
    });
  }

  async unapproveWorkItem(taskId: string, number: number): Promise<void> {
    const item = await this.item(taskId, number);
    await this.workItemRepository.updateWorkItem(item.id, {approvedAt: null});
  }

  async removeWorkItem(taskId: string, number: number): Promise<void> {
    const item = await this.item(taskId, number);
    await this.workItemRepository.deleteWorkItem(item.id);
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
  ): Promise<
    Pick<WorkItemChanges, 'milestoneId' | 'goalIds' | 'questionIds' | 'tagIds'>
  > {
    const links: Pick<
      WorkItemChanges,
      'milestoneId' | 'goalIds' | 'questionIds' | 'tagIds'
    > = {};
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
    if (input.questions !== undefined) {
      links.questionIds = [];
      for (const number of unique(input.questions)) {
        const question = await this.questionRepository.getQuestionByNumber(
          task.id,
          number,
        );
        if (question === null) throw new QuestionNotFoundError(number);
        links.questionIds.push(question.id);
      }
    }
    if (input.tagIds !== undefined) {
      links.tagIds = unique(input.tagIds);
      for (const tagId of links.tagIds) {
        const tag = await this.tagRepository.getTag(tagId);
        if (tag?.projectId !== task.projectId) {
          throw new TagNotFoundError(tagId);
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
