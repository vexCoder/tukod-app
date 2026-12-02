import type {
  GoalRepository,
  MilestoneRepository,
  TagRepository,
  TaskRecord,
  TaskRepository,
  WorkItemChanges,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import type {BoardEvents} from '../boards/board-events';
import type {GraphRunner} from '../boards/graph-runner';
import type {SessionService} from '../sessions/session.service';
import {TagNotFoundError} from '../projects/tag.errors';
import type {WorkflowService} from '../workflows/workflow.service';
import {GoalNotFoundError} from './goal.errors';
import {MilestoneNotFoundError} from './milestone.errors';
import {TaskNotFoundError} from './task.errors';
import {
  BlankWorkItemTitleError,
  WorkItemNotFoundError,
} from './work-item.errors';
import type {WorktreeService} from './worktree.service';

export interface WorkItemServiceDeps {
  taskRepository: TaskRepository;
  workItemRepository: WorkItemRepository;
  workflowService: WorkflowService;
  milestoneRepository: MilestoneRepository;
  goalRepository: GoalRepository;
  tagRepository: TagRepository;
  boardEvents: BoardEvents;
  worktreeService: WorktreeService;
  sessionService: SessionService;
  graphRunner: GraphRunner;
}

export interface WorkItemInput {
  title: string;
  description?: string;
  /** The task's milestone, by number. `null` for none. */
  milestone?: number | null;
  /** The task's goals it serves, by number. */
  goals?: number[];
  /** The project's tags it is about. */
  tagIds?: string[];
}

/** What is given changes; links given replace the ones it had. */
export type WorkItemEdit = Partial<WorkItemInput>;

/**
 * A task's work items, numbered W1, W2, … in the order they are done. Each one
 * is on its task's board, where it starts in the first column that isn't
 * started, and has its own folder from when it's made until it's removed or
 * its task is approved. Questions are the task's: a work item is linked only
 * to the ones its agent asked. Whoever watches the board hears of each
 * change.
 */
export class WorkItemService {
  private readonly taskRepository: TaskRepository;
  private readonly workItemRepository: WorkItemRepository;
  private readonly workflowService: WorkflowService;
  private readonly milestoneRepository: MilestoneRepository;
  private readonly goalRepository: GoalRepository;
  private readonly tagRepository: TagRepository;
  private readonly boardEvents: BoardEvents;
  private readonly worktreeService: WorktreeService;
  private readonly sessionService: SessionService;
  private readonly graphRunner: GraphRunner;

  constructor({
    taskRepository,
    workItemRepository,
    workflowService,
    milestoneRepository,
    goalRepository,
    tagRepository,
    boardEvents,
    worktreeService,
    sessionService,
    graphRunner,
  }: WorkItemServiceDeps) {
    this.taskRepository = taskRepository;
    this.workItemRepository = workItemRepository;
    this.workflowService = workflowService;
    this.milestoneRepository = milestoneRepository;
    this.goalRepository = goalRepository;
    this.tagRepository = tagRepository;
    this.boardEvents = boardEvents;
    this.worktreeService = worktreeService;
    this.sessionService = sessionService;
    this.graphRunner = graphRunner;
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

  /**
   * Adds it after the task's last work item, in the board's first column that
   * isn't started, or its first column if all are. It is in no column when
   * the task has no board, or the board no columns. Its own folder is made
   * from the combined folder as it is now, and the workflow's On item
   * created chains run.
   */
  async addWorkItem(
    taskId: string,
    input: WorkItemInput,
  ): Promise<WorkItemRecord> {
    const title = itemTitle(input.title);
    const task = await this.task(taskId);
    const columns = await this.workflowService.listBoardColumns(taskId);
    const first =
      columns.find(column => column.category === 'unstarted') ?? columns[0];
    const links = await this.links(task, input);
    const item = await this.workItemRepository.createWorkItem({
      taskId,
      title,
      description: input.description?.trim() ?? '',
      columnId: first?.id ?? null,
      milestoneId: links.milestoneId ?? null,
      goalIds: links.goalIds ?? [],
      tagIds: links.tagIds ?? [],
    });
    this.boardEvents.changed(taskId);
    const folder = await this.worktreeService.makeItemFolder(item.id);
    const made = folder === null ? item : {...item, worktreePath: folder};
    await this.graphRunner.fire(taskId, 'item_created', {item: made});
    return made;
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
   * Removes it: its agents stop, what it sent to the combined folder is
   * taken back out, and its folder goes.
   */
  async removeWorkItem(taskId: string, number: number): Promise<void> {
    const item = await this.item(taskId, number);
    const sessions = await this.sessionService.listWorkItemSessions(item.id);
    await Promise.all(sessions.map(s => this.sessionService.stop(s.id)));
    await this.worktreeService.removeItemFolder(item.id, {takeOut: true});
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
  ): Promise<Pick<WorkItemChanges, 'milestoneId' | 'goalIds' | 'tagIds'>> {
    const links: Pick<WorkItemChanges, 'milestoneId' | 'goalIds' | 'tagIds'> =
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
