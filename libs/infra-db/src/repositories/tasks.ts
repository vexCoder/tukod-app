import {randomUUID} from 'node:crypto';
import {and, asc, eq, max} from 'drizzle-orm';
import type {
  HeldSend,
  NewTask,
  TaskChanges,
  TaskNeed,
  TaskRecord,
  TaskRepository,
} from '../types';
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
        archivedAt: null,
        cleaning: null,
        fromBranch: task.fromBranch ?? null,
        columnId: task.columnId ?? null,
        lastAgentId: null,
        sendCounts: {},
        heldSends: [],
        envId: task.envId ?? null,
        envBy: task.envBy ?? null,
        filePicks: task.filePicks ?? [],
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
    return row ? recordOf(row) : null;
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
    return row ? recordOf(row) : null;
  }

  async listTasksByProject(projectId: string): Promise<TaskRecord[]> {
    const {tasks} = this.ctx.tables;
    const rows = await this.ctx.db
      .select()
      .from(tasks)
      .where(eq(tasks.projectId, projectId))
      .orderBy(asc(tasks.number));
    return rows.map(recordOf);
  }

  async listTasksByColumn(columnId: string): Promise<TaskRecord[]> {
    const {tasks} = this.ctx.tables;
    const rows = await this.ctx.db
      .select()
      .from(tasks)
      .where(eq(tasks.columnId, columnId))
      .orderBy(asc(tasks.createdAt), asc(tasks.number));
    return rows.map(recordOf);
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

  listNeedsByProject(projectId: string): Promise<TaskNeed[]> {
    const {taskNeeds, tasks} = this.ctx.tables;
    return this.ctx.db
      .select({taskId: taskNeeds.taskId, needsId: taskNeeds.needsId})
      .from(taskNeeds)
      .innerJoin(tasks, eq(tasks.id, taskNeeds.taskId))
      .where(eq(tasks.projectId, projectId))
      .orderBy(asc(tasks.number), asc(taskNeeds.position));
  }

  async setNeeds(taskId: string, needsIds: readonly string[]): Promise<void> {
    const {taskNeeds} = this.ctx.tables;
    await this.ctx.transaction(async db => {
      await db.delete(taskNeeds).where(eq(taskNeeds.taskId, taskId));
      if (needsIds.length === 0) return;
      await db
        .insert(taskNeeds)
        .values(
          needsIds.map((needsId, position) => ({taskId, needsId, position})),
        );
    });
  }
}

/** A task as it is kept: with nothing held, its column may be empty. */
function recordOf(
  row: Omit<TaskRecord, 'heldSends'> & {heldSends: HeldSend[] | null},
): TaskRecord {
  return {...row, heldSends: row.heldSends ?? []};
}
