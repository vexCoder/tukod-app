import {randomUUID} from 'node:crypto';
import {and, asc, eq, inArray, max} from 'drizzle-orm';
import type {Db} from '../adapters/sqlite/connection';
import type {FactRecord, FactRepository, NewFact} from '../types';
import type {RepositoryContext} from './context';

type FactRow = Omit<FactRecord, 'labelIds'>;

export class DrizzleFactRepository implements FactRepository {
  constructor(private readonly ctx: RepositoryContext) {}

  async upsertFact(fact: NewFact): Promise<FactRecord> {
    const {facts, factLabels} = this.ctx.tables;
    const {projectId, key, label, value, labelIds} = fact;
    // Finding the fact, writing it and its labels all happen in one transaction,
    // so two changes at once can't overwrite each other halfway.
    return this.ctx.transaction(async db => {
      const [existing] = await db
        .select({
          id: facts.id,
          position: facts.position,
          createdAt: facts.createdAt,
        })
        .from(facts)
        .where(and(eq(facts.projectId, projectId), eq(facts.key, key)))
        .limit(1);

      const updatedAt = new Date();
      let id: string;
      let position: number;
      let createdAt: Date;
      if (existing) {
        ({id, position, createdAt} = existing);
        await db
          .update(facts)
          .set({label, value, updatedAt})
          .where(eq(facts.id, id));
        await db.delete(factLabels).where(eq(factLabels.factId, id));
      } else {
        const [last] = await db
          .select({position: max(facts.position)})
          .from(facts)
          .where(eq(facts.projectId, projectId));
        id = randomUUID();
        position = (last?.position ?? 0) + 1;
        createdAt = updatedAt;
        await db.insert(facts).values({
          id,
          projectId,
          key,
          label,
          value,
          position,
          createdAt,
          updatedAt,
        });
      }
      if (labelIds.length > 0) {
        await db.insert(factLabels).values(
          labelIds.map((labelId, at) => ({
            factId: id,
            labelId,
            position: at,
          })),
        );
      }
      return {
        id,
        projectId,
        key,
        label,
        value,
        labelIds,
        position,
        createdAt,
        updatedAt,
      };
    });
  }

  async getFactByKey(
    projectId: string,
    key: string,
  ): Promise<FactRecord | null> {
    const {facts} = this.ctx.tables;
    const rows = await this.ctx.db
      .select()
      .from(facts)
      .where(and(eq(facts.projectId, projectId), eq(facts.key, key)))
      .limit(1);
    const [fact] = await this.withLabels(this.ctx.db, rows);
    return fact ?? null;
  }

  async listFactsByProject(projectId: string): Promise<FactRecord[]> {
    const {facts} = this.ctx.tables;
    const rows = await this.ctx.db
      .select()
      .from(facts)
      .where(eq(facts.projectId, projectId))
      .orderBy(asc(facts.position));
    return this.withLabels(this.ctx.db, rows);
  }

  async deleteFact(id: string): Promise<boolean> {
    const {facts} = this.ctx.tables;
    // Its label links go with it, by their foreign key.
    const deleted = await this.ctx.transaction(db =>
      db.delete(facts).where(eq(facts.id, id)).returning({id: facts.id}),
    );
    return deleted.length > 0;
  }

  private async withLabels(db: Db, rows: FactRow[]): Promise<FactRecord[]> {
    if (rows.length === 0) return [];
    const {factLabels} = this.ctx.tables;
    const links = await db
      .select()
      .from(factLabels)
      .where(
        inArray(
          factLabels.factId,
          rows.map(row => row.id),
        ),
      )
      .orderBy(asc(factLabels.factId), asc(factLabels.position));
    return rows.map(row => ({
      ...row,
      labelIds: links.filter(l => l.factId === row.id).map(l => l.labelId),
    }));
  }
}
