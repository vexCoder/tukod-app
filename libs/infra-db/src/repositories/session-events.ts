import {randomUUID} from 'node:crypto';
import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  gt,
  inArray,
  max,
  sql,
} from 'drizzle-orm';
import type {
  NewSessionEvent,
  SessionEventRecord,
  SessionEventRepository,
} from '../types';
import type {RepositoryContext} from './context';

export class DrizzleSessionEventRepository implements SessionEventRepository {
  constructor(private readonly ctx: RepositoryContext) {}

  async createEvent(event: NewSessionEvent): Promise<SessionEventRecord> {
    const {sessionEvents} = this.ctx.tables;
    // Reading the last seq and inserting the next one in one transaction means
    // two events can never get the same number.
    return this.ctx.transaction(async db => {
      const [last] = await db
        .select({seq: max(sessionEvents.seq)})
        .from(sessionEvents)
        .where(eq(sessionEvents.sessionId, event.sessionId));
      const record: SessionEventRecord = {
        id: randomUUID(),
        ...event,
        workItemId: event.workItemId ?? null,
        seq: (last?.seq ?? 0) + 1,
      };
      await db.insert(sessionEvents).values(record);
      return record;
    });
  }

  listEventsBySession(
    sessionId: string,
    afterSeq = 0,
  ): Promise<SessionEventRecord[]> {
    const {sessionEvents} = this.ctx.tables;
    return this.ctx.db
      .select()
      .from(sessionEvents)
      .where(
        and(
          eq(sessionEvents.sessionId, sessionId),
          gt(sessionEvents.seq, afterSeq),
        ),
      )
      .orderBy(asc(sessionEvents.seq));
  }

  listEventsByWorkItem(workItemId: string): Promise<SessionEventRecord[]> {
    const {sessionEvents} = this.ctx.tables;
    return this.ctx.db
      .select()
      .from(sessionEvents)
      .where(eq(sessionEvents.workItemId, workItemId))
      .orderBy(asc(sessionEvents.createdAt), sql`rowid`);
  }

  listEventsByTask(taskId: string): Promise<SessionEventRecord[]> {
    const {sessionEvents, sessions} = this.ctx.tables;
    return this.ctx.db
      .select(getTableColumns(sessionEvents))
      .from(sessionEvents)
      .innerJoin(sessions, eq(sessions.id, sessionEvents.sessionId))
      .where(eq(sessions.taskId, taskId))
      .orderBy(asc(sessionEvents.createdAt), sql`${sessionEvents}.rowid`);
  }

  async getLatestEvent(
    sessionId: string,
    types: readonly string[],
  ): Promise<SessionEventRecord | null> {
    if (types.length === 0) return null;
    const {sessionEvents} = this.ctx.tables;
    const [latest] = await this.ctx.db
      .select()
      .from(sessionEvents)
      .where(
        and(
          eq(sessionEvents.sessionId, sessionId),
          inArray(sessionEvents.type, [...types]),
        ),
      )
      .orderBy(desc(sessionEvents.seq))
      .limit(1);
    return latest ?? null;
  }

  async getFirstEvent(
    sessionId: string,
    types: readonly string[],
  ): Promise<SessionEventRecord | null> {
    if (types.length === 0) return null;
    const {sessionEvents} = this.ctx.tables;
    const [first] = await this.ctx.db
      .select()
      .from(sessionEvents)
      .where(
        and(
          eq(sessionEvents.sessionId, sessionId),
          inArray(sessionEvents.type, [...types]),
        ),
      )
      .orderBy(asc(sessionEvents.seq))
      .limit(1);
    return first ?? null;
  }
}
