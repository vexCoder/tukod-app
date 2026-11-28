import type {
  MilestoneRecord,
  MilestoneRepository,
  TaskRepository,
} from '@tukod/infra-db';
import {
  BlankMilestoneTitleError,
  MilestoneNotFoundError,
} from './milestone.errors';
import {TaskNotFoundError} from './task.errors';

export interface MilestoneServiceDeps {
  taskRepository: TaskRepository;
  milestoneRepository: MilestoneRepository;
}

/** A task's milestones, numbered M1, M2, …: where its work stops for review. */
export class MilestoneService {
  private readonly taskRepository: TaskRepository;
  private readonly milestoneRepository: MilestoneRepository;

  constructor({taskRepository, milestoneRepository}: MilestoneServiceDeps) {
    this.taskRepository = taskRepository;
    this.milestoneRepository = milestoneRepository;
  }

  /** By number. */
  listMilestones(taskId: string): Promise<MilestoneRecord[]> {
    return this.milestoneRepository.listMilestonesByTask(taskId);
  }

  async addMilestone(taskId: string, title: string): Promise<MilestoneRecord> {
    const checked = milestoneTitle(title);
    if ((await this.taskRepository.getTask(taskId)) === null) {
      throw new TaskNotFoundError(taskId);
    }
    return this.milestoneRepository.createMilestone({taskId, title: checked});
  }

  async renameMilestone(
    taskId: string,
    number: number,
    title: string,
  ): Promise<void> {
    const checked = milestoneTitle(title);
    const milestone = await this.milestone(taskId, number);
    await this.milestoneRepository.updateMilestone(milestone.id, {
      title: checked,
    });
  }

  /** Its work items stay, in no milestone. */
  async removeMilestone(taskId: string, number: number): Promise<void> {
    const milestone = await this.milestone(taskId, number);
    await this.milestoneRepository.deleteMilestone(milestone.id);
  }

  private async milestone(
    taskId: string,
    number: number,
  ): Promise<MilestoneRecord> {
    const milestone = await this.milestoneRepository.getMilestoneByNumber(
      taskId,
      number,
    );
    if (milestone === null) throw new MilestoneNotFoundError(number);
    return milestone;
  }
}

function milestoneTitle(title: string): string {
  const trimmed = title.trim();
  if (trimmed === '') throw new BlankMilestoneTitleError();
  return trimmed;
}
