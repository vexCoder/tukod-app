import {randomUUID} from 'node:crypto';
import {and, asc, eq, isNull, sql} from 'drizzle-orm';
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
      .where(
        and(eq(sessions.projectId, projectId), isNull(sessions.workItemId)),
      )
      .orderBy(asc(sessions.createdAt), sql`rowid`)
      .limit(1);
    return row ?? null;
  }

  listSessionsByWorkItem(workItemId: string): Promise<SessionRecord[]> {
    const {sessions} = this.ctx.tables;
    return this.ctx.db
      .select()
      .from(sessions)
      .where(eq(sessions.workItemId, workItemId))
      .orderBy(asc(sessions.createdAt), sql`rowid`);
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
