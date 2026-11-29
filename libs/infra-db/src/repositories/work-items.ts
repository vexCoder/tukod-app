import {randomUUID} from 'node:crypto';
import {and, asc, eq, inArray, isNotNull, max, sql} from 'drizzle-orm';
import type {Db} from '../adapters/sqlite/connection';
import type {
  NewWorkItem,
  WorkItemChanges,
  WorkItemRecord,
  WorkItemRepository,
} from '../types';
import type {RepositoryContext} from './context';

type WorkItemRow = Omit<WorkItemRecord, 'goalIds' | 'questionIds' | 'tagIds'>;
type Links = Partial<
  Pick<WorkItemRecord, 'goalIds' | 'questionIds' | 'tagIds'>
>;

export class DrizzleWorkItemRepository implements WorkItemRepository {
  constructor(private readonly ctx: RepositoryContext) {}

  createWorkItem(item: NewWorkItem): Promise<WorkItemRecord> {
    const {workItems} = this.ctx.tables;
    const {goalIds, questionIds, tagIds, ...fields} = item;
    // Numbered and linked in the same transaction: all of it lands, or none.
    return this.ctx.transaction(async db => {
      const [last] = await db
        .select({number: max(workItems.number)})
        .from(workItems)
        .where(eq(workItems.taskId, item.taskId));
      const now = new Date();
      const row: WorkItemRow = {
        id: randomUUID(),
        ...fields,
        number: (last?.number ?? 0) + 1,
        approvedAt: null,
        pendingTransitionId: null,
        outcome: null,
        createdAt: now,
        updatedAt: now,
      };
      await db.insert(workItems).values(row);
      await this.writeLinks(db, row.id, {goalIds, questionIds, tagIds});
      return {...row, goalIds, questionIds, tagIds};
    });
  }

  async getWorkItem(id: string): Promise<WorkItemRecord | null> {
    const {workItems} = this.ctx.tables;
    const rows = await this.ctx.db
      .select()
      .from(workItems)
      .where(eq(workItems.id, id))
      .limit(1);
    const [item] = await this.withLinks(this.ctx.db, rows);
    return item ?? null;
  }

  async getWorkItemByNumber(
    taskId: string,
    number: number,
  ): Promise<WorkItemRecord | null> {
    const {workItems} = this.ctx.tables;
    const rows = await this.ctx.db
      .select()
      .from(workItems)
      .where(and(eq(workItems.taskId, taskId), eq(workItems.number, number)))
      .limit(1);
    const [item] = await this.withLinks(this.ctx.db, rows);
    return item ?? null;
  }

  async listWorkItemsByTask(taskId: string): Promise<WorkItemRecord[]> {
    const {workItems} = this.ctx.tables;
    const rows = await this.ctx.db
      .select()
      .from(workItems)
      .where(eq(workItems.taskId, taskId))
      .orderBy(asc(workItems.number));
    return this.withLinks(this.ctx.db, rows);
  }

  async listWorkItemsWithPendingMoves(): Promise<WorkItemRecord[]> {
    const {workItems} = this.ctx.tables;
    const rows = await this.ctx.db
      .select()
      .from(workItems)
      .where(isNotNull(workItems.pendingTransitionId))
      .orderBy(asc(workItems.createdAt), sql`rowid`);
    return this.withLinks(this.ctx.db, rows);
  }

  updateWorkItem(id: string, changes: WorkItemChanges): Promise<boolean> {
    const {workItems} = this.ctx.tables;
    const {goalIds, questionIds, tagIds, ...fields} = changes;
    return this.ctx.transaction(async db => {
      const updated = await db
        .update(workItems)
        .set({...fields, updatedAt: new Date()})
        .where(eq(workItems.id, id))
        .returning({id: workItems.id});
      if (updated.length === 0) return false;
      await this.writeLinks(db, id, {goalIds, questionIds, tagIds});
      return true;
    });
  }

  async deleteWorkItem(id: string): Promise<boolean> {
    const {workItems} = this.ctx.tables;
    // Its links go with it, by their foreign keys.
    const deleted = await this.ctx.transaction(db =>
      db
        .delete(workItems)
        .where(eq(workItems.id, id))
        .returning({id: workItems.id}),
    );
    return deleted.length > 0;
  }

  /** Replaces each list of links given, whole and in order. */
  private async writeLinks(
    db: Db,
    workItemId: string,
    {goalIds, questionIds, tagIds}: Links,
  ): Promise<void> {
    const {workItemGoals, workItemQuestions, workItemTags} = this.ctx.tables;
    if (goalIds) {
      await db
        .delete(workItemGoals)
        .where(eq(workItemGoals.workItemId, workItemId));
      if (goalIds.length > 0) {
        await db
          .insert(workItemGoals)
          .values(
            goalIds.map((goalId, position) => ({workItemId, goalId, position})),
          );
      }
    }
    if (questionIds) {
      await db
        .delete(workItemQuestions)
        .where(eq(workItemQuestions.workItemId, workItemId));
      if (questionIds.length > 0) {
        await db.insert(workItemQuestions).values(
          questionIds.map((questionId, position) => ({
            workItemId,
            questionId,
            position,
          })),
        );
      }
    }
    if (tagIds) {
      await db
        .delete(workItemTags)
        .where(eq(workItemTags.workItemId, workItemId));
      if (tagIds.length > 0) {
        await db
          .insert(workItemTags)
          .values(
            tagIds.map((tagId, position) => ({workItemId, tagId, position})),
          );
      }
    }
  }

  private async withLinks(
    db: Db,
    rows: WorkItemRow[],
  ): Promise<WorkItemRecord[]> {
    if (rows.length === 0) return [];
    const {workItemGoals, workItemQuestions, workItemTags} = this.ctx.tables;
    const ids = rows.map(row => row.id);
    const goals = await db
      .select()
      .from(workItemGoals)
      .where(inArray(workItemGoals.workItemId, ids))
      .orderBy(asc(workItemGoals.position));
    const questions = await db
      .select()
      .from(workItemQuestions)
      .where(inArray(workItemQuestions.workItemId, ids))
      .orderBy(asc(workItemQuestions.position));
    const tags = await db
      .select()
      .from(workItemTags)
      .where(inArray(workItemTags.workItemId, ids))
      .orderBy(asc(workItemTags.position));
    return rows.map(row => ({
      ...row,
      goalIds: goals.filter(l => l.workItemId === row.id).map(l => l.goalId),
      questionIds: questions
        .filter(l => l.workItemId === row.id)
        .map(l => l.questionId),
      tagIds: tags.filter(l => l.workItemId === row.id).map(l => l.tagId),
    }));
  }
}
