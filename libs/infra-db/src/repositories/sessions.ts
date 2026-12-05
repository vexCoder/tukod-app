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
      taskId: session.taskId ?? null,
      workItemId: session.workItemId ?? null,
      agentId: session.agentId ?? null,
      agentSessionId: null,
      clearedAt: null,
      mode: session.mode ?? null,
      model: session.model ?? null,
      effort: session.effort ?? null,
      autoCompact: session.autoCompact ?? null,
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

  listSessionsByProject(projectId: string | null): Promise<SessionRecord[]> {
    const {sessions} = this.ctx.tables;
    return this.ctx.db
      .select()
      .from(sessions)
      .where(
        and(
          projectId === null
            ? isNull(sessions.projectId)
            : eq(sessions.projectId, projectId),
          isNull(sessions.taskId),
        ),
      )
      .orderBy(asc(sessions.createdAt), sql`rowid`);
  }

  listSessionsByTask(taskId: string): Promise<SessionRecord[]> {
    const {sessions} = this.ctx.tables;
    return this.ctx.db
      .select()
      .from(sessions)
      .where(eq(sessions.taskId, taskId))
      .orderBy(asc(sessions.createdAt), sql`rowid`);
  }

  async findAgentSession(
    agentId: string,
    workItemId: string | null,
  ): Promise<SessionRecord | null> {
    const {sessions} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(sessions)
      .where(
        and(
          eq(sessions.agentId, agentId),
          isNull(sessions.clearedAt),
          workItemId === null
            ? isNull(sessions.workItemId)
            : eq(sessions.workItemId, workItemId),
        ),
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

  async deleteSession(id: string): Promise<boolean> {
    const {sessions} = this.ctx.tables;
    // Its log goes with it, and its questions let go of it, by their keys.
    const deleted = await this.ctx.db
      .delete(sessions)
      .where(eq(sessions.id, id))
      .returning({id: sessions.id});
    return deleted.length > 0;
  }
}
