import {randomUUID} from 'node:crypto';
import {asc, eq} from 'drizzle-orm';
import type {
  NewSession,
  SessionChanges,
  SessionRecord,
  SessionRepository,
} from '../types';
import type {RepositoryContext} from './context';

export class DrizzleSessionRepository implements SessionRepository {
  constructor(private readonly ctx: RepositoryContext) {}

  async createSession(session: NewSession): Promise<SessionRecord> {
    const {sessions} = this.ctx.tables;
    const now = new Date();
    const record: SessionRecord = {
      id: randomUUID(),
      ...session,
      agentSessionId: null,
      createdAt: now,
      updatedAt: now,
    };
    await this.ctx.transaction(db => db.insert(sessions).values(record));
    return record;
  }

  async getSession(id: string): Promise<SessionRecord | null> {
    const {sessions} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(sessions)
      .where(eq(sessions.id, id))
      .limit(1);
    return row ?? null;
  }

  async getSessionByProject(projectId: string): Promise<SessionRecord | null> {
    const {sessions} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(sessions)
      .where(eq(sessions.projectId, projectId))
      .orderBy(asc(sessions.createdAt), asc(sessions.id))
      .limit(1);
    return row ?? null;
  }

  async updateSession(id: string, changes: SessionChanges): Promise<boolean> {
    const {sessions} = this.ctx.tables;
    const updated = await this.ctx.transaction(db =>
      db
        .update(sessions)
        .set({...changes, updatedAt: new Date()})
        .where(eq(sessions.id, id))
        .returning({id: sessions.id}),
    );
    return updated.length > 0;
  }
}
