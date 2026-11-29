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

/** What is given changes. A title can't be made blank. */
export interface MilestoneEdit {
  title?: string;
  description?: string;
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

  /** Its description is what it covers, in more words. None by default. */
  async addMilestone(
    taskId: string,
    title: string,
    description = '',
  ): Promise<MilestoneRecord> {
    const checked = milestoneTitle(title);
    if ((await this.taskRepository.getTask(taskId)) === null) {
      throw new TaskNotFoundError(taskId);
    }
    return this.milestoneRepository.createMilestone({
      taskId,
      title: checked,
      description: description.trim(),
    });
  }

  async updateMilestone(
    taskId: string,
    number: number,
    edit: MilestoneEdit,
  ): Promise<void> {
    const changes = {
      ...(edit.title !== undefined && {title: milestoneTitle(edit.title)}),
      ...(edit.description !== undefined && {
        description: edit.description.trim(),
      }),
    };
    const milestone = await this.milestone(taskId, number);
    await this.milestoneRepository.updateMilestone(milestone.id, changes);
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
