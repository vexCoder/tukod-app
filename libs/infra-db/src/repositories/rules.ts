import {randomUUID} from 'node:crypto';
import {asc, eq, max} from 'drizzle-orm';
import type {NewRule, RuleChanges, RuleRecord, RuleRepository} from '../types';
import type {RepositoryContext} from './context';

export class DrizzleRuleRepository implements RuleRepository {
  constructor(private readonly ctx: RepositoryContext) {}

  async createRule(rule: NewRule): Promise<RuleRecord> {
    const {rules} = this.ctx.tables;
    // Reading the last position and inserting the next one in one transaction
    // means two rules can never get the same place.
    return this.ctx.transaction(async db => {
      const [last] = await db
        .select({position: max(rules.position)})
        .from(rules)
        .where(eq(rules.projectId, rule.projectId));
      const record: RuleRecord = {
        id: randomUUID(),
        ...rule,
        position: (last?.position ?? 0) + 1,
      };
      await db.insert(rules).values(record);
      return record;
    });
  }

  async getRule(id: string): Promise<RuleRecord | null> {
    const {rules} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(rules)
      .where(eq(rules.id, id))
      .limit(1);
    return row ?? null;
  }

  listRulesByProject(projectId: string): Promise<RuleRecord[]> {
    const {rules} = this.ctx.tables;
    return this.ctx.db
      .select()
      .from(rules)
      .where(eq(rules.projectId, projectId))
      .orderBy(asc(rules.position));
  }

  async updateRule(id: string, changes: RuleChanges): Promise<boolean> {
    const {rules} = this.ctx.tables;
    if (Object.keys(changes).length === 0) {
      return (await this.getRule(id)) !== null;
    }
    const updated = await this.ctx.transaction(db =>
      db
        .update(rules)
        .set(changes)
        .where(eq(rules.id, id))
        .returning({id: rules.id}),
    );
    return updated.length > 0;
  }

  async deleteRule(id: string): Promise<boolean> {
    const {rules} = this.ctx.tables;
    const deleted = await this.ctx.transaction(db =>
      db.delete(rules).where(eq(rules.id, id)).returning({id: rules.id}),
    );
    return deleted.length > 0;
  }
}
