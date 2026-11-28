import {randomUUID} from 'node:crypto';
import {and, asc, eq, sql} from 'drizzle-orm';
import type {NewTag, TagChanges, TagRecord, TagRepository} from '../types';
import type {RepositoryContext} from './context';

export class DrizzleTagRepository implements TagRepository {
  constructor(private readonly ctx: RepositoryContext) {}

  async createTag(tag: NewTag): Promise<TagRecord> {
    const {tags} = this.ctx.tables;
    const record: TagRecord = {id: randomUUID(), ...tag};
    await this.ctx.transaction(db => db.insert(tags).values(record));
    return record;
  }

  async getTag(id: string): Promise<TagRecord | null> {
    const {tags} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(tags)
      .where(eq(tags.id, id))
      .limit(1);
    return row ?? null;
  }

  async getTagByName(
    projectId: string,
    name: string,
  ): Promise<TagRecord | null> {
    const {tags} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(tags)
      .where(and(eq(tags.projectId, projectId), eq(tags.name, name)))
      .limit(1);
    return row ?? null;
  }

  listTagsByProject(projectId: string): Promise<TagRecord[]> {
    const {tags} = this.ctx.tables;
    return this.ctx.db
      .select()
      .from(tags)
      .where(eq(tags.projectId, projectId))
      .orderBy(sql`lower(${tags.name})`, asc(tags.id));
  }

  async updateTag(id: string, changes: TagChanges): Promise<boolean> {
    const {tags} = this.ctx.tables;
    const updated = await this.ctx.transaction(db =>
      db
        .update(tags)
        .set(changes)
        .where(eq(tags.id, id))
        .returning({id: tags.id}),
    );
    return updated.length > 0;
  }

  async deleteTag(id: string): Promise<boolean> {
    const {tags, projects} = this.ctx.tables;
    // Facts point at tags from inside a JSON column, which no foreign key can
    // reach, so the tag is taken off them here, in the same transaction.
    return this.ctx.transaction(async db => {
      const [deleted] = await db
        .delete(tags)
        .where(eq(tags.id, id))
        .returning({projectId: tags.projectId});
      if (!deleted) return false;

      const [project] = await db
        .select({facts: projects.facts})
        .from(projects)
        .where(eq(projects.id, deleted.projectId));
      if (project) {
        const facts = project.facts.map(fact => ({
          ...fact,
          tagIds: fact.tagIds.filter(tagId => tagId !== id),
        }));
        await db
          .update(projects)
          .set({facts})
          .where(eq(projects.id, deleted.projectId));
      }
      return true;
    });
  }
}
