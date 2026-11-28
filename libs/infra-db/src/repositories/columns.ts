import {randomUUID} from 'node:crypto';
import {asc, eq, max} from 'drizzle-orm';
import type {
  ColumnChanges,
  ColumnRecord,
  ColumnRepository,
  NewColumn,
} from '../types';
import type {RepositoryContext} from './context';

export class DrizzleColumnRepository implements ColumnRepository {
  constructor(private readonly ctx: RepositoryContext) {}

  createColumn(column: NewColumn): Promise<ColumnRecord> {
    const {columns} = this.ctx.tables;
    // Reading the last position and adding after it in one transaction, so
    // two additions at once can't take the same place.
    return this.ctx.transaction(async db => {
      const [last] = await db
        .select({position: max(columns.position)})
        .from(columns)
        .where(eq(columns.workflowId, column.workflowId));
      const now = new Date();
      const record: ColumnRecord = {
        id: randomUUID(),
        ...column,
        position: (last?.position ?? 0) + 1,
        createdAt: now,
        updatedAt: now,
      };
      await db.insert(columns).values(record);
      return record;
    });
  }

  async getColumn(id: string): Promise<ColumnRecord | null> {
    const {columns} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(columns)
      .where(eq(columns.id, id))
      .limit(1);
    return row ?? null;
  }

  listColumnsByWorkflow(workflowId: string): Promise<ColumnRecord[]> {
    const {columns} = this.ctx.tables;
    return this.ctx.db
      .select()
      .from(columns)
      .where(eq(columns.workflowId, workflowId))
      .orderBy(asc(columns.position));
  }

  async updateColumn(id: string, changes: ColumnChanges): Promise<boolean> {
    const {columns} = this.ctx.tables;
    const updated = await this.ctx.transaction(db =>
      db
        .update(columns)
        .set({...changes, updatedAt: new Date()})
        .where(eq(columns.id, id))
        .returning({id: columns.id}),
    );
    return updated.length > 0;
  }

  async deleteColumn(id: string): Promise<boolean> {
    const {columns} = this.ctx.tables;
    // Its transitions go with it by their foreign keys; work items in it
    // stop it, by theirs.
    const deleted = await this.ctx.transaction(db =>
      db.delete(columns).where(eq(columns.id, id)).returning({id: columns.id}),
    );
    return deleted.length > 0;
  }
}
