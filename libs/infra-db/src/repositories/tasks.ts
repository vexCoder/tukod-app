import {randomUUID} from 'node:crypto';
import {and, asc, eq, max} from 'drizzle-orm';
import type {NewTask, TaskChanges, TaskRecord, TaskRepository} from '../types';
import type {RepositoryContext} from './context';

export class DrizzleTaskRepository implements TaskRepository {
  constructor(private readonly ctx: RepositoryContext) {}

  createTask(task: NewTask): Promise<TaskRecord> {
    const {tasks} = this.ctx.tables;
    // Numbered in the same transaction, so two at once can't share a number.
    return this.ctx.transaction(async db => {
      const [last] = await db
        .select({number: max(tasks.number)})
        .from(tasks)
        .where(eq(tasks.projectId, task.projectId));
      const now = new Date();
      const record: TaskRecord = {
        id: randomUUID(),
        ...task,
        number: (last?.number ?? 0) + 1,
        cancelledAt: null,
        worktreePath: null,
        approvedAt: null,
        fromBranch: task.fromBranch ?? null,
        columnId: task.columnId ?? null,
        runningNodeId: null,
        sendCounts: {},
        heldSend: null,
        createdAt: now,
        updatedAt: now,
      };
      await db.insert(tasks).values(record);
      return record;
    });
  }

  async getTask(id: string): Promise<TaskRecord | null> {
    const {tasks} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(tasks)
      .where(eq(tasks.id, id))
      .limit(1);
    return row ?? null;
  }

  async getTaskByNumber(
    projectId: string,
    number: number,
  ): Promise<TaskRecord | null> {
    const {tasks} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(tasks)
      .where(and(eq(tasks.projectId, projectId), eq(tasks.number, number)))
      .limit(1);
    return row ?? null;
  }

  listTasksByProject(projectId: string): Promise<TaskRecord[]> {
    const {tasks} = this.ctx.tables;
    return this.ctx.db
      .select()
      .from(tasks)
      .where(eq(tasks.projectId, projectId))
      .orderBy(asc(tasks.number));
  }

  listTasksByColumn(columnId: string): Promise<TaskRecord[]> {
    const {tasks} = this.ctx.tables;
    return this.ctx.db
      .select()
      .from(tasks)
      .where(eq(tasks.columnId, columnId))
      .orderBy(asc(tasks.createdAt), asc(tasks.number));
  }

  async updateTask(id: string, changes: TaskChanges): Promise<boolean> {
    const {tasks} = this.ctx.tables;
    const updated = await this.ctx.transaction(db =>
      db
        .update(tasks)
        .set({...changes, updatedAt: new Date()})
        .where(eq(tasks.id, id))
        .returning({id: tasks.id}),
    );
    return updated.length > 0;
  }

  async deleteTask(id: string): Promise<boolean> {
    const {tasks} = this.ctx.tables;
    // Its questions, milestones, goals and work items go with it, by their
    // foreign keys.
    const deleted = await this.ctx.transaction(db =>
      db.delete(tasks).where(eq(tasks.id, id)).returning({id: tasks.id}),
    );
    return deleted.length > 0;
  }
}
