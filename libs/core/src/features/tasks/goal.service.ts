import type {GoalRecord, GoalRepository, TaskRepository} from '@tukod/infra-db';
import type {BoardEvents} from '../boards/board-events';
import {BlankGoalError, GoalNotFoundError} from './goal.errors';
import {TaskNotFoundError} from './task.errors';

export interface GoalServiceDeps {
  taskRepository: TaskRepository;
  goalRepository: GoalRepository;
  boardEvents: BoardEvents;
}

/** What is given changes. Its text can't be made blank. */
export interface GoalEdit {
  text?: string;
  description?: string;
}

/** A task's goals, numbered G1, G2, …: what is true once it's done. */
export class GoalService {
  private readonly taskRepository: TaskRepository;
  private readonly goalRepository: GoalRepository;
  private readonly boardEvents: BoardEvents;

  constructor({taskRepository, goalRepository, boardEvents}: GoalServiceDeps) {
    this.taskRepository = taskRepository;
    this.goalRepository = goalRepository;
    this.boardEvents = boardEvents;
  }

  /** By number. */
  listGoals(taskId: string): Promise<GoalRecord[]> {
    return this.goalRepository.listGoalsByTask(taskId);
  }

  /** Its description is what it means, in more words. None by default. */
  async addGoal(
    taskId: string,
    text: string,
    description = '',
  ): Promise<GoalRecord> {
    const checked = goalText(text);
    if ((await this.taskRepository.getTask(taskId)) === null) {
      throw new TaskNotFoundError(taskId);
    }
    const added = await this.goalRepository.createGoal({
      taskId,
      text: checked,
      description: description.trim(),
    });
    this.boardEvents.changed(taskId);
    return added;
  }

  async updateGoal(
    taskId: string,
    number: number,
    edit: GoalEdit,
  ): Promise<void> {
    const changes = {
      ...(edit.text !== undefined && {text: goalText(edit.text)}),
      ...(edit.description !== undefined && {
        description: edit.description.trim(),
      }),
    };
    const goal = await this.goal(taskId, number);
    await this.goalRepository.updateGoal(goal.id, changes);
    this.boardEvents.changed(taskId);
  }

  /** Also takes it off the work items that served it. */
  async removeGoal(taskId: string, number: number): Promise<void> {
    const goal = await this.goal(taskId, number);
    await this.goalRepository.deleteGoal(goal.id);
    this.boardEvents.changed(taskId);
  }

  private async goal(taskId: string, number: number): Promise<GoalRecord> {
    const goal = await this.goalRepository.getGoalByNumber(taskId, number);
    if (goal === null) throw new GoalNotFoundError(number);
    return goal;
  }
}

function goalText(text: string): string {
  const trimmed = text.trim();
  if (trimmed === '') throw new BlankGoalError();
  return trimmed;
}
