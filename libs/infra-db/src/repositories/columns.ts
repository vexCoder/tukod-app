import {randomUUID} from 'node:crypto';
import {asc, eq, max} from 'drizzle-orm';
import type {ColumnRecord, ColumnRepository} from '../types';
import type {RepositoryContext} from './context';

export class DrizzleColumnRepository implements ColumnRepository {
  constructor(private readonly ctx: RepositoryContext) {}

  createColumns(projectId: string, names: string[]): Promise<ColumnRecord[]> {
    const {columns} = this.ctx.tables;
    // Reading the last position and adding after it in one transaction, so
    // two additions at once can't take the same place.
    return this.ctx.transaction(async db => {
      const [last] = await db
        .select({position: max(columns.position)})
        .from(columns)
        .where(eq(columns.projectId, projectId));
      const now = new Date();
      const start = last?.position ?? 0;
      const records: ColumnRecord[] = names.map((name, at) => ({
        id: randomUUID(),
        projectId,
        name,
        position: start + at + 1,
        createdAt: now,
        updatedAt: now,
      }));
      if (records.length > 0) await db.insert(columns).values(records);
      return records;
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

  listColumnsByProject(projectId: string): Promise<ColumnRecord[]> {
    const {columns} = this.ctx.tables;
    return this.ctx.db
      .select()
      .from(columns)
      .where(eq(columns.projectId, projectId))
      .orderBy(asc(columns.position));
  }
}
