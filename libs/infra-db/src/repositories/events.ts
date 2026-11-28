import {randomUUID} from 'node:crypto';
import {asc, eq, max} from 'drizzle-orm';
import type {EventRecord, EventStore, NewEvent} from '../types';
import type {RepositoryContext} from './context';

export class EventRepository implements EventStore {
  constructor(private readonly ctx: RepositoryContext) {}

  async append(event: NewEvent): Promise<EventRecord> {
    const {events} = this.ctx.tables;
    // Reading the last seq and inserting the next one in one transaction means
    // two appends can never get the same number.
    return this.ctx.transaction(async db => {
      const [last] = await db
        .select({seq: max(events.seq)})
        .from(events)
        .where(eq(events.sessionId, event.sessionId));
      const record: EventRecord = {
        id: randomUUID(),
        seq: (last?.seq ?? 0) + 1,
        ...event,
      };
      await db.insert(events).values(record);
      return record;
    });
  }

  listBySession(sessionId: string): Promise<EventRecord[]> {
    const {events} = this.ctx.tables;
    return this.ctx.db
      .select()
      .from(events)
      .where(eq(events.sessionId, sessionId))
      .orderBy(asc(events.seq));
  }
}
