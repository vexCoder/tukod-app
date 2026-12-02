import {randomUUID} from 'node:crypto';
import {asc, eq, max} from 'drizzle-orm';
import type {
  NewWorkflowAgent,
  WorkflowAgentChanges,
  WorkflowAgentRecord,
  WorkflowAgentRepository,
} from '../types';
import type {RepositoryContext} from './context';

export class DrizzleWorkflowAgentRepository implements WorkflowAgentRepository {
  constructor(private readonly ctx: RepositoryContext) {}

  createAgent(agent: NewWorkflowAgent): Promise<WorkflowAgentRecord> {
    const {workflowAgents} = this.ctx.tables;
    // Reading the last position and adding after it in one transaction, so
    // two additions at once can't take the same place.
    return this.ctx.transaction(async db => {
      const [last] = await db
        .select({position: max(workflowAgents.position)})
        .from(workflowAgents)
        .where(eq(workflowAgents.workflowId, agent.workflowId));
      const now = new Date();
      const record: WorkflowAgentRecord = {
        id: randomUUID(),
        ...agent,
        position: (last?.position ?? 0) + 1,
        createdAt: now,
        updatedAt: now,
      };
      await db.insert(workflowAgents).values(record);
      return record;
    });
  }

  async getAgent(id: string): Promise<WorkflowAgentRecord | null> {
    const {workflowAgents} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(workflowAgents)
      .where(eq(workflowAgents.id, id))
      .limit(1);
    return row ?? null;
  }

  listAgentsByWorkflow(workflowId: string): Promise<WorkflowAgentRecord[]> {
    const {workflowAgents} = this.ctx.tables;
    return this.ctx.db
      .select()
      .from(workflowAgents)
      .where(eq(workflowAgents.workflowId, workflowId))
      .orderBy(asc(workflowAgents.position));
  }

  async updateAgent(
    id: string,
    changes: WorkflowAgentChanges,
  ): Promise<boolean> {
    const {workflowAgents} = this.ctx.tables;
    const updated = await this.ctx.transaction(db =>
      db
        .update(workflowAgents)
        .set({...changes, updatedAt: new Date()})
        .where(eq(workflowAgents.id, id))
        .returning({id: workflowAgents.id}),
    );
    return updated.length > 0;
  }

  async deleteAgent(id: string): Promise<boolean> {
    const {workflowAgents} = this.ctx.tables;
    return this.ctx.transaction(async db => {
      // Agents that forked from it start fresh instead.
      await db
        .update(workflowAgents)
        .set({forkFromAgentId: null, updatedAt: new Date()})
        .where(eq(workflowAgents.forkFromAgentId, id));
      const deleted = await db
        .delete(workflowAgents)
        .where(eq(workflowAgents.id, id))
        .returning({id: workflowAgents.id});
      return deleted.length > 0;
    });
  }
}
