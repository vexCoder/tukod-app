import {asc, eq} from 'drizzle-orm';
import type {
  CodingAgentChanges,
  CodingAgentDefaults,
  CodingAgentRepository,
} from '../types';
import type {RepositoryContext} from './context';

export class DrizzleCodingAgentRepository implements CodingAgentRepository {
  constructor(private readonly ctx: RepositoryContext) {}

  async getDefaults(agent: string): Promise<CodingAgentDefaults | null> {
    const {codingAgents} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(codingAgents)
      .where(eq(codingAgents.agent, agent))
      .limit(1);
    return row ?? null;
  }

  listDefaults(): Promise<CodingAgentDefaults[]> {
    const {codingAgents} = this.ctx.tables;
    return this.ctx.db
      .select()
      .from(codingAgents)
      .orderBy(asc(codingAgents.agent));
  }

  async setDefaults(agent: string, changes: CodingAgentChanges): Promise<void> {
    const {codingAgents} = this.ctx.tables;
    const updatedAt = new Date();
    // Made with what is given, or only what is given changed, in one
    // statement, so two at once both land.
    await this.ctx.transaction(db =>
      db
        .insert(codingAgents)
        .values({
          agent,
          mode: null,
          model: null,
          effort: null,
          autoCompact: null,
          signedOut: false,
          ...changes,
          updatedAt,
        })
        .onConflictDoUpdate({
          target: codingAgents.agent,
          set: {...changes, updatedAt},
        }),
    );
  }
}
