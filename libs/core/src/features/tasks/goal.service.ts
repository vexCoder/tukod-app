import type {GoalRecord, GoalRepository, TaskRepository} from '@tukod/infra-db';
import {BlankGoalError, GoalNotFoundError} from './goal.errors';
import {TaskNotFoundError} from './task.errors';

export interface GoalServiceDeps {
  taskRepository: TaskRepository;
  goalRepository: GoalRepository;
}

/** A task's goals, numbered G1, G2, …: what is true once it's done. */
export class GoalService {
  private readonly taskRepository: TaskRepository;
  private readonly goalRepository: GoalRepository;

  constructor({taskRepository, goalRepository}: GoalServiceDeps) {
    this.taskRepository = taskRepository;
    this.goalRepository = goalRepository;
  }

  /** By number. */
  listGoals(taskId: string): Promise<GoalRecord[]> {
    return this.goalRepository.listGoalsByTask(taskId);
  }

  async addGoal(taskId: string, text: string): Promise<GoalRecord> {
    const checked = goalText(text);
    if ((await this.taskRepository.getTask(taskId)) === null) {
      throw new TaskNotFoundError(taskId);
    }
    return this.goalRepository.createGoal({taskId, text: checked});
  }

  async updateGoal(
    taskId: string,
    number: number,
    text: string,
  ): Promise<void> {
    const checked = goalText(text);
    const goal = await this.goal(taskId, number);
    await this.goalRepository.updateGoal(goal.id, {text: checked});
  }

  /** Also takes it off the work items that served it. */
  async removeGoal(taskId: string, number: number): Promise<void> {
    const goal = await this.goal(taskId, number);
    await this.goalRepository.deleteGoal(goal.id);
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
