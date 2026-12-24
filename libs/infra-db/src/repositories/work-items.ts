import {randomUUID} from 'node:crypto';
import {and, asc, eq, inArray, max} from 'drizzle-orm';
import type {Db} from '../adapters/sqlite/connection';
import type {
  NewWorkItem,
  TaskLabel,
  WorkItemChanges,
  WorkItemRecord,
  WorkItemRepository,
} from '../types';
import type {RepositoryContext} from './context';

type WorkItemRow = Omit<WorkItemRecord, 'goalIds' | 'labelIds'>;
type Links = Partial<Pick<WorkItemRecord, 'goalIds' | 'labelIds'>>;

export class DrizzleWorkItemRepository implements WorkItemRepository {
  constructor(private readonly ctx: RepositoryContext) {}

  createWorkItem(item: NewWorkItem): Promise<WorkItemRecord> {
    const {workItems} = this.ctx.tables;
    const {goalIds, labelIds, ...fields} = item;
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
        status: 'todo',
        request: null,
        outcome: null,
        createdAt: now,
        updatedAt: now,
      };
      await db.insert(workItems).values(row);
      await this.writeLinks(db, row.id, {goalIds, labelIds});
      return {...row, goalIds, labelIds};
    });
  }

  listTaskLabelsByProject(projectId: string): Promise<TaskLabel[]> {
    const {tasks, workItemLabels, workItems} = this.ctx.tables;
    return this.ctx.db
      .selectDistinct({
        taskId: workItems.taskId,
        labelId: workItemLabels.labelId,
      })
      .from(workItemLabels)
      .innerJoin(workItems, eq(workItems.id, workItemLabels.workItemId))
      .innerJoin(tasks, eq(tasks.id, workItems.taskId))
      .where(eq(tasks.projectId, projectId));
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

  updateWorkItem(id: string, changes: WorkItemChanges): Promise<boolean> {
    const {workItems} = this.ctx.tables;
    const {goalIds, labelIds, ...fields} = changes;
    return this.ctx.transaction(async db => {
      const updated = await db
        .update(workItems)
        .set({...fields, updatedAt: new Date()})
        .where(eq(workItems.id, id))
        .returning({id: workItems.id});
      if (updated.length === 0) return false;
      await this.writeLinks(db, id, {goalIds, labelIds});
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
    {goalIds, labelIds}: Links,
  ): Promise<void> {
    const {workItemGoals, workItemLabels} = this.ctx.tables;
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
    if (labelIds) {
      await db
        .delete(workItemLabels)
        .where(eq(workItemLabels.workItemId, workItemId));
      if (labelIds.length > 0) {
        await db.insert(workItemLabels).values(
          labelIds.map((labelId, position) => ({
            workItemId,
            labelId,
            position,
          })),
        );
      }
    }
  }

  private async withLinks(
    db: Db,
    rows: WorkItemRow[],
  ): Promise<WorkItemRecord[]> {
    if (rows.length === 0) return [];
    const {workItemGoals, workItemLabels} = this.ctx.tables;
    const ids = rows.map(row => row.id);
    const goals = await db
      .select()
      .from(workItemGoals)
      .where(inArray(workItemGoals.workItemId, ids))
      .orderBy(asc(workItemGoals.position));
    const labels = await db
      .select()
      .from(workItemLabels)
      .where(inArray(workItemLabels.workItemId, ids))
      .orderBy(asc(workItemLabels.position));
    return rows.map(row => ({
      ...row,
      goalIds: goals.filter(l => l.workItemId === row.id).map(l => l.goalId),
      labelIds: labels.filter(l => l.workItemId === row.id).map(l => l.labelId),
    }));
  }
}
