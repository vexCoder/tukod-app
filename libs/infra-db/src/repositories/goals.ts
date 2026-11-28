import {randomUUID} from 'node:crypto';
import {and, asc, eq, max} from 'drizzle-orm';
import type {GoalChanges, GoalRecord, GoalRepository, NewGoal} from '../types';
import type {RepositoryContext} from './context';

export class DrizzleGoalRepository implements GoalRepository {
  constructor(private readonly ctx: RepositoryContext) {}

  createGoal(goal: NewGoal): Promise<GoalRecord> {
    const {goals} = this.ctx.tables;
    // Numbered in the same transaction, so two at once can't share a number.
    return this.ctx.transaction(async db => {
      const [last] = await db
        .select({number: max(goals.number)})
        .from(goals)
        .where(eq(goals.taskId, goal.taskId));
      const now = new Date();
      const record: GoalRecord = {
        id: randomUUID(),
        ...goal,
        number: (last?.number ?? 0) + 1,
        createdAt: now,
        updatedAt: now,
      };
      await db.insert(goals).values(record);
      return record;
    });
  }

  async getGoal(id: string): Promise<GoalRecord | null> {
    const {goals} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(goals)
      .where(eq(goals.id, id))
      .limit(1);
    return row ?? null;
  }

  async getGoalByNumber(
    taskId: string,
    number: number,
  ): Promise<GoalRecord | null> {
    const {goals} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(goals)
      .where(and(eq(goals.taskId, taskId), eq(goals.number, number)))
      .limit(1);
    return row ?? null;
  }

  listGoalsByTask(taskId: string): Promise<GoalRecord[]> {
    const {goals} = this.ctx.tables;
    return this.ctx.db
      .select()
      .from(goals)
      .where(eq(goals.taskId, taskId))
      .orderBy(asc(goals.number));
  }

  async updateGoal(id: string, changes: GoalChanges): Promise<boolean> {
    const {goals} = this.ctx.tables;
    const updated = await this.ctx.transaction(db =>
      db
        .update(goals)
        .set({...changes, updatedAt: new Date()})
        .where(eq(goals.id, id))
        .returning({id: goals.id}),
    );
    return updated.length > 0;
  }

  async deleteGoal(id: string): Promise<boolean> {
    const {goals} = this.ctx.tables;
    // Its links to work items go with it, by their foreign key.
    const deleted = await this.ctx.transaction(db =>
      db.delete(goals).where(eq(goals.id, id)).returning({id: goals.id}),
    );
    return deleted.length > 0;
  }
}
