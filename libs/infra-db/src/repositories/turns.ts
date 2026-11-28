import {randomUUID} from 'node:crypto';
import {asc, eq} from 'drizzle-orm';
import type {TurnRecord, TurnStore, Usage} from '../types';
import type {RepositoryContext} from './context';
import {usageFromColumns, usageToColumns} from './usage';

export class TurnRepository implements TurnStore {
  constructor(private readonly ctx: RepositoryContext) {}

  async start(turn: {
    sessionId: string;
    prompt: string;
    startedAt: Date;
  }): Promise<string> {
    const {turns} = this.ctx.tables;
    const id = randomUUID();
    await this.ctx.transaction(db => db.insert(turns).values({id, ...turn}));
    return id;
  }

  async end(
    id: string,
    end: {stopReason: string; endedAt: Date; usage: Usage | null},
  ): Promise<void> {
    const {turns} = this.ctx.tables;
    await this.ctx.transaction(db =>
      db
        .update(turns)
        .set({
          stopReason: end.stopReason,
          endedAt: end.endedAt,
          ...usageToColumns(end.usage),
        })
        .where(eq(turns.id, id)),
    );
  }

  async listBySession(sessionId: string): Promise<TurnRecord[]> {
    const {turns} = this.ctx.tables;
    const rows = await this.ctx.db
      .select()
      .from(turns)
      .where(eq(turns.sessionId, sessionId))
      .orderBy(asc(turns.startedAt), asc(turns.id));
    return rows.map(
      ({contextUsed, contextSize, costAmount, costCurrency, ...rest}) => ({
        ...rest,
        usage: usageFromColumns({
          contextUsed,
          contextSize,
          costAmount,
          costCurrency,
        }),
      }),
    );
  }
}
