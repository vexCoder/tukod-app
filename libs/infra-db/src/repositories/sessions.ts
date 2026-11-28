import {desc, eq} from 'drizzle-orm';
import type {NewSession, SessionRecord, SessionStore} from '../types';
import type {RepositoryContext} from './context';

export class SessionRepository implements SessionStore {
  constructor(private readonly ctx: RepositoryContext) {}

  async create(session: NewSession): Promise<void> {
    const {sessions} = this.ctx.tables;
    await this.ctx.transaction(db =>
      db.insert(sessions).values({
        ...session,
        model: session.model ?? null,
        effort: session.effort ?? null,
      }),
    );
  }

  async close(id: string, closedAt: Date): Promise<void> {
    const {sessions} = this.ctx.tables;
    await this.ctx.transaction(db =>
      db.update(sessions).set({closedAt}).where(eq(sessions.id, id)),
    );
  }

  async get(id: string): Promise<SessionRecord | null> {
    const {sessions} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(sessions)
      .where(eq(sessions.id, id))
      .limit(1);
    return row ?? null;
  }

  list(): Promise<SessionRecord[]> {
    const {sessions} = this.ctx.tables;
    return this.ctx.db
      .select()
      .from(sessions)
      .orderBy(desc(sessions.startedAt), desc(sessions.id));
  }
}
