import {randomUUID} from 'node:crypto';
import {and, asc, eq, max} from 'drizzle-orm';
import type {
  MilestoneChanges,
  MilestoneRecord,
  MilestoneRepository,
  NewMilestone,
} from '../types';
import type {RepositoryContext} from './context';

export class DrizzleMilestoneRepository implements MilestoneRepository {
  constructor(private readonly ctx: RepositoryContext) {}

  createMilestone(milestone: NewMilestone): Promise<MilestoneRecord> {
    const {milestones} = this.ctx.tables;
    // Numbered in the same transaction, so two at once can't share a number.
    return this.ctx.transaction(async db => {
      const [last] = await db
        .select({number: max(milestones.number)})
        .from(milestones)
        .where(eq(milestones.taskId, milestone.taskId));
      const now = new Date();
      const record: MilestoneRecord = {
        id: randomUUID(),
        ...milestone,
        number: (last?.number ?? 0) + 1,
        createdAt: now,
        updatedAt: now,
      };
      await db.insert(milestones).values(record);
      return record;
    });
  }

  async getMilestone(id: string): Promise<MilestoneRecord | null> {
    const {milestones} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(milestones)
      .where(eq(milestones.id, id))
      .limit(1);
    return row ?? null;
  }

  async getMilestoneByNumber(
    taskId: string,
    number: number,
  ): Promise<MilestoneRecord | null> {
    const {milestones} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(milestones)
      .where(and(eq(milestones.taskId, taskId), eq(milestones.number, number)))
      .limit(1);
    return row ?? null;
  }

  listMilestonesByTask(taskId: string): Promise<MilestoneRecord[]> {
    const {milestones} = this.ctx.tables;
    return this.ctx.db
      .select()
      .from(milestones)
      .where(eq(milestones.taskId, taskId))
      .orderBy(asc(milestones.number));
  }

  async updateMilestone(
    id: string,
    changes: MilestoneChanges,
  ): Promise<boolean> {
    const {milestones} = this.ctx.tables;
    const updated = await this.ctx.transaction(db =>
      db
        .update(milestones)
        .set({...changes, updatedAt: new Date()})
        .where(eq(milestones.id, id))
        .returning({id: milestones.id}),
    );
    return updated.length > 0;
  }

  async deleteMilestone(id: string): Promise<boolean> {
    const {milestones} = this.ctx.tables;
    // Its work items stay, with no milestone, by their foreign key.
    const deleted = await this.ctx.transaction(db =>
      db
        .delete(milestones)
        .where(eq(milestones.id, id))
        .returning({id: milestones.id}),
    );
    return deleted.length > 0;
  }
}
