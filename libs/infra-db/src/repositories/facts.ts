import {randomUUID} from 'node:crypto';
import {and, asc, eq, inArray, max} from 'drizzle-orm';
import type {Db} from '../adapters/sqlite/connection';
import type {FactRecord, FactRepository, NewFact} from '../types';
import type {RepositoryContext} from './context';

type FactRow = Omit<FactRecord, 'tagIds'>;

export class DrizzleFactRepository implements FactRepository {
  constructor(private readonly ctx: RepositoryContext) {}

  async upsertFact(fact: NewFact): Promise<FactRecord> {
    const {facts, factTags} = this.ctx.tables;
    const {projectId, key, label, value, tagIds} = fact;
    // Finding the fact, writing it and its tags all happen in one transaction,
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
        await db.delete(factTags).where(eq(factTags.factId, id));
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
      if (tagIds.length > 0) {
        await db
          .insert(factTags)
          .values(
            tagIds.map((tagId, at) => ({factId: id, tagId, position: at})),
          );
      }
      return {
        id,
        projectId,
        key,
        label,
        value,
        tagIds,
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
    const [fact] = await this.withTags(this.ctx.db, rows);
    return fact ?? null;
  }

  async listFactsByProject(projectId: string): Promise<FactRecord[]> {
    const {facts} = this.ctx.tables;
    const rows = await this.ctx.db
      .select()
      .from(facts)
      .where(eq(facts.projectId, projectId))
      .orderBy(asc(facts.position));
    return this.withTags(this.ctx.db, rows);
  }

  async deleteFact(id: string): Promise<boolean> {
    const {facts} = this.ctx.tables;
    // Its tag links go with it, by their foreign key.
    const deleted = await this.ctx.transaction(db =>
      db.delete(facts).where(eq(facts.id, id)).returning({id: facts.id}),
    );
    return deleted.length > 0;
  }

  private async withTags(db: Db, rows: FactRow[]): Promise<FactRecord[]> {
    if (rows.length === 0) return [];
    const {factTags} = this.ctx.tables;
    const links = await db
      .select()
      .from(factTags)
      .where(
        inArray(
          factTags.factId,
          rows.map(row => row.id),
        ),
      )
      .orderBy(asc(factTags.factId), asc(factTags.position));
    return rows.map(row => ({
      ...row,
      tagIds: links.filter(l => l.factId === row.id).map(l => l.tagId),
    }));
  }
}
