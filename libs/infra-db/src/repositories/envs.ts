import {randomUUID} from 'node:crypto';
import {asc, eq, sql} from 'drizzle-orm';
import type {EnvChanges, EnvRecord, EnvRepository, NewEnv} from '../types';
import type {RepositoryContext} from './context';

export class DrizzleEnvRepository implements EnvRepository {
  constructor(private readonly ctx: RepositoryContext) {}

  async createEnv(env: NewEnv): Promise<EnvRecord> {
    const {envs} = this.ctx.tables;
    const now = new Date();
    const record: EnvRecord = {
      id: randomUUID(),
      ...env,
      createdAt: now,
      updatedAt: now,
    };
    await this.ctx.transaction(db => db.insert(envs).values(record));
    return record;
  }

  async getEnv(id: string): Promise<EnvRecord | null> {
    const {envs} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(envs)
      .where(eq(envs.id, id))
      .limit(1);
    return row ?? null;
  }

  listEnvsByProject(projectId: string): Promise<EnvRecord[]> {
    const {envs} = this.ctx.tables;
    return this.ctx.db
      .select()
      .from(envs)
      .where(eq(envs.projectId, projectId))
      .orderBy(sql`lower(${envs.name})`, asc(envs.id));
  }

  async updateEnv(id: string, changes: EnvChanges): Promise<boolean> {
    const {envs} = this.ctx.tables;
    const updated = await this.ctx.transaction(db =>
      db
        .update(envs)
        .set({...changes, updatedAt: new Date()})
        .where(eq(envs.id, id))
        .returning({id: envs.id}),
    );
    return updated.length > 0;
  }

  async deleteEnv(id: string): Promise<boolean> {
    const {envs} = this.ctx.tables;
    const deleted = await this.ctx.transaction(db =>
      db.delete(envs).where(eq(envs.id, id)).returning({id: envs.id}),
    );
    return deleted.length > 0;
  }
}
