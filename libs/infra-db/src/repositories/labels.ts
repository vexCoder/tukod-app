import {randomUUID} from 'node:crypto';
import {and, asc, eq, sql} from 'drizzle-orm';
import type {
  NewLabel,
  LabelChanges,
  LabelRecord,
  LabelRepository,
} from '../types';
import type {RepositoryContext} from './context';

export class DrizzleLabelRepository implements LabelRepository {
  constructor(private readonly ctx: RepositoryContext) {}

  async createLabel(label: NewLabel): Promise<LabelRecord> {
    const {labels} = this.ctx.tables;
    const now = new Date();
    const record: LabelRecord = {
      id: randomUUID(),
      ...label,
      createdAt: now,
      updatedAt: now,
    };
    await this.ctx.transaction(db => db.insert(labels).values(record));
    return record;
  }

  async getLabel(id: string): Promise<LabelRecord | null> {
    const {labels} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(labels)
      .where(eq(labels.id, id))
      .limit(1);
    return row ?? null;
  }

  async getLabelByName(
    projectId: string,
    name: string,
  ): Promise<LabelRecord | null> {
    const {labels} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(labels)
      .where(and(eq(labels.projectId, projectId), eq(labels.name, name)))
      .limit(1);
    return row ?? null;
  }

  listLabelsByProject(projectId: string): Promise<LabelRecord[]> {
    const {labels} = this.ctx.tables;
    return this.ctx.db
      .select()
      .from(labels)
      .where(eq(labels.projectId, projectId))
      .orderBy(sql`lower(${labels.name})`, asc(labels.id));
  }

  async updateLabel(id: string, changes: LabelChanges): Promise<boolean> {
    const {labels} = this.ctx.tables;
    const updated = await this.ctx.transaction(db =>
      db
        .update(labels)
        .set({...changes, updatedAt: new Date()})
        .where(eq(labels.id, id))
        .returning({id: labels.id}),
    );
    return updated.length > 0;
  }

  async deleteLabel(id: string): Promise<boolean> {
    const {labels} = this.ctx.tables;
    // Its links to facts and work items go with it, by their foreign keys.
    const deleted = await this.ctx.transaction(db =>
      db.delete(labels).where(eq(labels.id, id)).returning({id: labels.id}),
    );
    return deleted.length > 0;
  }
}
