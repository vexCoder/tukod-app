import type {
  CodeCommentRecord,
  CodeCommentRepository,
  CommentPlace,
  TaskRepository,
  WorkItemRepository,
} from '@tukod/infra-db';
import type {BoardEvents} from '../boards/board-events';
import {
  BlankCodeCommentError,
  CodeCommentNotFoundError,
} from './code-comment.errors';
import {TaskNotFoundError} from './task.errors';
import {WorkItemNotFoundError} from './work-item.errors';

export interface CodeCommentServiceDeps {
  taskRepository: TaskRepository;
  workItemRepository: WorkItemRepository;
  codeCommentRepository: CodeCommentRepository;
  boardEvents: BoardEvents;
}

/** A code comment, with the number of the work item whose lines it is about. */
export interface CodeComment extends Omit<CodeCommentRecord, 'workItemId'> {
  /** `null` for lines of none, or of one that was deleted. */
  item: number | null;
}

export interface CodeCommentInput {
  path: string;
  place: CommentPlace;
  text: string;
  /** The work item whose lines they are, by number. `null` for none's. */
  item: number | null;
}

/**
 * What the person says about lines of a task's changes, numbered C1, C2, …
 * They are the task's as soon as they are written, for its agents to read
 * when told of them. One is open until an agent is through with it, and says
 * what it did.
 */
export class CodeCommentService {
  private readonly taskRepository: TaskRepository;
  private readonly workItemRepository: WorkItemRepository;
  private readonly codeCommentRepository: CodeCommentRepository;
  private readonly boardEvents: BoardEvents;

  constructor({
    taskRepository,
    workItemRepository,
    codeCommentRepository,
    boardEvents,
  }: CodeCommentServiceDeps) {
    this.taskRepository = taskRepository;
    this.workItemRepository = workItemRepository;
    this.codeCommentRepository = codeCommentRepository;
    this.boardEvents = boardEvents;
  }

  /** By number. */
  async listComments(taskId: string): Promise<CodeComment[]> {
    const items = await this.workItemRepository.listWorkItemsByTask(taskId);
    const numbers = new Map(items.map(item => [item.id, item.number]));
    const comments =
      await this.codeCommentRepository.listCommentsByTask(taskId);
    return comments.map(comment =>
      withItem(comment, numbers.get(comment.workItemId ?? '') ?? null),
    );
  }

  async addComment(
    taskId: string,
    {path, place, text, item: number}: CodeCommentInput,
  ): Promise<CodeComment> {
    const said = commentText(text);
    if ((await this.taskRepository.getTask(taskId)) === null) {
      throw new TaskNotFoundError(taskId);
    }
    const item =
      number === null
        ? null
        : await this.workItemRepository.getWorkItemByNumber(taskId, number);
    if (number !== null && item === null) {
      throw new WorkItemNotFoundError(number);
    }
    const added = await this.codeCommentRepository.createComment({
      taskId,
      workItemId: item?.id ?? null,
      path,
      place,
      text: said,
    });
    this.boardEvents.changed(taskId);
    return withItem(added, number);
  }

  /** The person says something else: it is open again. */
  async editComment(
    taskId: string,
    number: number,
    text: string,
  ): Promise<void> {
    await this.update(taskId, number, {
      text: commentText(text),
      askedAt: null,
      doneAt: null,
      outcome: null,
    });
  }

  async removeComment(taskId: string, number: number): Promise<void> {
    const {id} = await this.comment(taskId, number);
    await this.codeCommentRepository.deleteComment(id);
    this.boardEvents.changed(taskId);
  }

  /** They were sent as a request for changes: they aren't sent so again. One deleted meanwhile is left out. */
  async markAsked(taskId: string, numbers: readonly number[]): Promise<void> {
    const askedAt = new Date();
    const comments =
      await this.codeCommentRepository.listCommentsByTask(taskId);
    for (const {id, number} of comments) {
      if (!numbers.includes(number)) continue;
      await this.codeCommentRepository.updateComment(id, {askedAt});
    }
    this.boardEvents.changed(taskId);
  }

  /** An agent is through with it: `outcome` is what it did, or its answer. */
  async finishComment(
    taskId: string,
    number: number,
    outcome: string,
  ): Promise<void> {
    await this.update(taskId, number, {
      doneAt: new Date(),
      outcome: commentText(outcome),
    });
  }

  private async update(
    taskId: string,
    number: number,
    changes: Parameters<CodeCommentRepository['updateComment']>[1],
  ): Promise<void> {
    const {id} = await this.comment(taskId, number);
    await this.codeCommentRepository.updateComment(id, changes);
    this.boardEvents.changed(taskId);
  }

  private async comment(
    taskId: string,
    number: number,
  ): Promise<CodeCommentRecord> {
    const comment = await this.codeCommentRepository.getCommentByNumber(
      taskId,
      number,
    );
    if (comment === null) throw new CodeCommentNotFoundError(number);
    return comment;
  }
}

function withItem(
  comment: CodeCommentRecord,
  item: number | null,
): CodeComment {
  const {id, taskId, number, path, place, text} = comment;
  const {askedAt, doneAt, outcome, createdAt, updatedAt} = comment;
  return {
    id,
    taskId,
    number,
    item,
    path,
    place,
    text,
    askedAt,
    doneAt,
    outcome,
    createdAt,
    updatedAt,
  };
}

function commentText(text: string): string {
  const trimmed = text.trim();
  if (trimmed === '') throw new BlankCodeCommentError();
  return trimmed;
}
