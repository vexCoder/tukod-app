import {randomUUID} from 'node:crypto';
import {asc, eq, sql} from 'drizzle-orm';
import type {
  NewWorkflowNode,
  WorkflowNodeChanges,
  WorkflowNodeRecord,
  WorkflowNodeRepository,
} from '../types';
import type {RepositoryContext} from './context';

export class DrizzleWorkflowNodeRepository implements WorkflowNodeRepository {
  constructor(private readonly ctx: RepositoryContext) {}

  async createNode(node: NewWorkflowNode): Promise<WorkflowNodeRecord> {
    const {workflowNodes} = this.ctx.tables;
    const now = new Date();
    const record: WorkflowNodeRecord = {
      id: randomUUID(),
      ...node,
      createdAt: now,
      updatedAt: now,
    };
    await this.ctx.transaction(db => db.insert(workflowNodes).values(record));
    return record;
  }

  async getNode(id: string): Promise<WorkflowNodeRecord | null> {
    const {workflowNodes} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(workflowNodes)
      .where(eq(workflowNodes.id, id))
      .limit(1);
    return row ?? null;
  }

  listNodesByWorkflow(workflowId: string): Promise<WorkflowNodeRecord[]> {
    const {workflowNodes} = this.ctx.tables;
    return this.ctx.db
      .select()
      .from(workflowNodes)
      .where(eq(workflowNodes.workflowId, workflowId))
      .orderBy(asc(workflowNodes.createdAt), sql`rowid`);
  }

  async updateNode(id: string, changes: WorkflowNodeChanges): Promise<boolean> {
    const {workflowNodes} = this.ctx.tables;
    const updated = await this.ctx.transaction(db =>
      db
        .update(workflowNodes)
        .set({...changes, updatedAt: new Date()})
        .where(eq(workflowNodes.id, id))
        .returning({id: workflowNodes.id}),
    );
    return updated.length > 0;
  }

  async deleteNode(id: string): Promise<boolean> {
    const {workflowNodes} = this.ctx.tables;
    // Its wires go with it, by their foreign keys.
    const deleted = await this.ctx.transaction(db =>
      db
        .delete(workflowNodes)
        .where(eq(workflowNodes.id, id))
        .returning({id: workflowNodes.id}),
    );
    return deleted.length > 0;
  }
}
