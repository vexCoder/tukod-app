import {randomUUID} from 'node:crypto';
import {and, asc, eq, gt, max} from 'drizzle-orm';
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
}
