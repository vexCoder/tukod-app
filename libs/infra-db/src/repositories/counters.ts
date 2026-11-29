import {sql} from 'drizzle-orm';
import type {CounterRepository} from '../types';
import type {RepositoryContext} from './context';

export class DrizzleCounterRepository implements CounterRepository {
  constructor(private readonly ctx: RepositoryContext) {}

  async nextCounter(projectId: string): Promise<number> {
    const {counters} = this.ctx.tables;
    const now = new Date();
    // Made at 1, or one added, in one statement, so two at once differ.
    const [row] = await this.ctx.transaction(db =>
      db
        .insert(counters)
        .values({projectId, value: 1, createdAt: now, updatedAt: now})
        .onConflictDoUpdate({
          target: counters.projectId,
          set: {value: sql`${counters.value} + 1`, updatedAt: now},
        })
        .returning({value: counters.value}),
    );
    if (!row) throw new Error(`No counter for project "${projectId}".`);
    return row.value;
  }
}
