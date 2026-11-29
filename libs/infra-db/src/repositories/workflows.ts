import {randomUUID} from 'node:crypto';
import {asc, eq, isNull, sql} from 'drizzle-orm';
import type {Db} from '../adapters/sqlite/connection';
import type {
  ColumnRecord,
  NewWorkflow,
  TransitionRecord,
  WorkflowChanges,
  WorkflowRecord,
  WorkflowRepository,
  WorkflowShape,
} from '../types';
import type {RepositoryContext} from './context';

export class DrizzleWorkflowRepository implements WorkflowRepository {
  constructor(private readonly ctx: RepositoryContext) {}

  async createWorkflow(workflow: NewWorkflow): Promise<WorkflowRecord> {
    const record = this.record(workflow);
    await this.ctx.transaction(db =>
      db.insert(this.ctx.tables.workflows).values(record),
    );
    return record;
  }

  async getWorkflow(id: string): Promise<WorkflowRecord | null> {
    const {workflows} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(workflows)
      .where(eq(workflows.id, id))
      .limit(1);
    return row ?? null;
  }

  async getWorkflowByTask(taskId: string): Promise<WorkflowRecord | null> {
    const {workflows} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(workflows)
      .where(eq(workflows.taskId, taskId))
      .limit(1);
    return row ?? null;
  }

  listWorkflows(): Promise<WorkflowRecord[]> {
    const {workflows} = this.ctx.tables;
    return this.ctx.db
      .select()
      .from(workflows)
      .where(isNull(workflows.taskId))
      .orderBy(asc(workflows.createdAt), sql`rowid`);
  }

  async updateWorkflow(id: string, changes: WorkflowChanges): Promise<boolean> {
    const {workflows} = this.ctx.tables;
    const updated = await this.ctx.transaction(db =>
      db
        .update(workflows)
        .set({...changes, updatedAt: new Date()})
        .where(eq(workflows.id, id))
        .returning({id: workflows.id}),
    );
    return updated.length > 0;
  }

  async deleteWorkflow(id: string): Promise<boolean> {
    const {workflows} = this.ctx.tables;
    // Its columns and transitions go with it, by their foreign keys.
    const deleted = await this.ctx.transaction(db =>
      db
        .delete(workflows)
        .where(eq(workflows.id, id))
        .returning({id: workflows.id}),
    );
    return deleted.length > 0;
  }

  copyWorkflow(id: string, copy: NewWorkflow): Promise<WorkflowRecord> {
    const {columns, transitions} = this.ctx.tables;
    return this.ctx.transaction(async db => {
      const from = await db
        .select()
        .from(columns)
        .where(eq(columns.workflowId, id))
        .orderBy(asc(columns.position));
      const ways = await db
        .select()
        .from(transitions)
        .where(eq(transitions.workflowId, id))
        .orderBy(asc(transitions.createdAt), sql`rowid`);
      // The copy's columns are named by the old ids, so its transitions can
      // find them.
      return this.write(db, copy, {
        columns: from.map(column => ({
          ref: column.id,
          name: column.name,
          x: column.x,
          y: column.y,
          kind: column.kind,
          category: column.category,
          color: column.color,
          prompt: column.prompt,
          canEdit: column.canEdit,
          session: column.session,
          onEnter: column.onEnter,
          onLeave: column.onLeave,
        })),
        transitions: ways.map(way => ({
          from: way.fromColumnId,
          to: way.toColumnId,
          name: way.name,
          trigger: way.trigger,
          prompt: way.prompt,
          formLabel: way.formLabel,
          before: way.before,
          after: way.after,
        })),
      });
    });
  }

  seedWorkflow(
    name: string,
    shape: WorkflowShape,
  ): Promise<WorkflowRecord | null> {
    const {workflows} = this.ctx.tables;
    // Looking and making in one transaction, so two seeds at once make one.
    return this.ctx.transaction(async db => {
      const [saved] = await db
        .select({id: workflows.id})
        .from(workflows)
        .where(isNull(workflows.taskId))
        .limit(1);
      if (saved) return null;
      return this.write(db, {name, taskId: null}, shape);
    });
  }

  /** Writes a whole workflow inside the transaction `db` is part of. */
  private async write(
    db: Db,
    workflow: NewWorkflow,
    shape: WorkflowShape,
  ): Promise<WorkflowRecord> {
    const {workflows, columns, transitions} = this.ctx.tables;
    const record = this.record(workflow);
    await db.insert(workflows).values(record);
    const ids = new Map<string, string>();
    const made: ColumnRecord[] = shape.columns.map(({ref, ...column}, at) => {
      const id = randomUUID();
      ids.set(ref, id);
      return {
        ...column,
        id,
        workflowId: record.id,
        position: at + 1,
        createdAt: record.createdAt,
        updatedAt: record.createdAt,
      };
    });
    if (made.length > 0) await db.insert(columns).values(made);
    const ways: TransitionRecord[] = shape.transitions.map(
      ({from, to, ...way}) => ({
        ...way,
        id: randomUUID(),
        workflowId: record.id,
        fromColumnId: columnOf(ids, from),
        toColumnId: columnOf(ids, to),
        createdAt: record.createdAt,
        updatedAt: record.createdAt,
      }),
    );
    if (ways.length > 0) await db.insert(transitions).values(ways);
    return record;
  }

  private record(workflow: NewWorkflow): WorkflowRecord {
    const now = new Date();
    return {id: randomUUID(), ...workflow, createdAt: now, updatedAt: now};
  }
}

function columnOf(ids: Map<string, string>, ref: string): string {
  const id = ids.get(ref);
  if (id === undefined) {
    throw new Error(
      `A transition points at a column "${ref}" it doesn't have.`,
    );
  }
  return id;
}
