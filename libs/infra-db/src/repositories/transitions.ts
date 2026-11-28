import {randomUUID} from 'node:crypto';
import {asc, eq, sql} from 'drizzle-orm';
import type {
  NewTransition,
  TransitionChanges,
  TransitionRecord,
  TransitionRepository,
} from '../types';
import type {RepositoryContext} from './context';

export class DrizzleTransitionRepository implements TransitionRepository {
  constructor(private readonly ctx: RepositoryContext) {}

  async createTransition(transition: NewTransition): Promise<TransitionRecord> {
    const {transitions} = this.ctx.tables;
    const now = new Date();
    const record: TransitionRecord = {
      id: randomUUID(),
      ...transition,
      createdAt: now,
      updatedAt: now,
    };
    await this.ctx.transaction(db => db.insert(transitions).values(record));
    return record;
  }

  async getTransition(id: string): Promise<TransitionRecord | null> {
    const {transitions} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(transitions)
      .where(eq(transitions.id, id))
      .limit(1);
    return row ?? null;
  }

  listTransitionsByWorkflow(workflowId: string): Promise<TransitionRecord[]> {
    const {transitions} = this.ctx.tables;
    return this.ctx.db
      .select()
      .from(transitions)
      .where(eq(transitions.workflowId, workflowId))
      .orderBy(asc(transitions.createdAt), sql`rowid`);
  }

  async updateTransition(
    id: string,
    changes: TransitionChanges,
  ): Promise<boolean> {
    const {transitions} = this.ctx.tables;
    const updated = await this.ctx.transaction(db =>
      db
        .update(transitions)
        .set({...changes, updatedAt: new Date()})
        .where(eq(transitions.id, id))
        .returning({id: transitions.id}),
    );
    return updated.length > 0;
  }

  async deleteTransition(id: string): Promise<boolean> {
    const {transitions} = this.ctx.tables;
    const deleted = await this.ctx.transaction(db =>
      db
        .delete(transitions)
        .where(eq(transitions.id, id))
        .returning({id: transitions.id}),
    );
    return deleted.length > 0;
  }
}
