import {randomUUID} from 'node:crypto';
import {asc, eq, sql} from 'drizzle-orm';
import type {NewWire, WireRecord, WireRepository} from '../types';
import type {RepositoryContext} from './context';

export class DrizzleWireRepository implements WireRepository {
  constructor(private readonly ctx: RepositoryContext) {}

  async createWire(wire: NewWire): Promise<WireRecord> {
    const {wires} = this.ctx.tables;
    const now = new Date();
    const record: WireRecord = {
      id: randomUUID(),
      ...wire,
      createdAt: now,
      updatedAt: now,
    };
    await this.ctx.transaction(db => db.insert(wires).values(record));
    return record;
  }

  listWiresByWorkflow(workflowId: string): Promise<WireRecord[]> {
    const {wires} = this.ctx.tables;
    return this.ctx.db
      .select()
      .from(wires)
      .where(eq(wires.workflowId, workflowId))
      .orderBy(asc(wires.createdAt), sql`rowid`);
  }

  async deleteWire(id: string): Promise<boolean> {
    const {wires} = this.ctx.tables;
    const deleted = await this.ctx.transaction(db =>
      db.delete(wires).where(eq(wires.id, id)).returning({id: wires.id}),
    );
    return deleted.length > 0;
  }
}
