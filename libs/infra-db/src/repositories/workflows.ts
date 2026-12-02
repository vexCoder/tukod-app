import {randomUUID} from 'node:crypto';
import {and, asc, count, eq, isNotNull, isNull, sql} from 'drizzle-orm';
import type {Db} from '../adapters/sqlite/connection';
import type {
  ColumnRecord,
  NewWorkflow,
  WireRecord,
  WorkflowAgentRecord,
  WorkflowChanges,
  WorkflowNodeRecord,
  WorkflowRecord,
  WorkflowRepository,
  WorkflowShape,
} from '../types';
import type {RepositoryContext} from './context';

/** The keys of a node's config that hold the ids of its workflow's things. */
const REF_KEYS = {
  columnId: 'column',
  fromColumnId: 'column',
  agentId: 'agent',
} as const;

export class DrizzleWorkflowRepository implements WorkflowRepository {
  constructor(private readonly ctx: RepositoryContext) {}

  async createWorkflow(workflow: NewWorkflow): Promise<WorkflowRecord> {
    const record = this.record(workflow);
    await this.ctx.transaction(db =>
      db.insert(this.ctx.tables.workflows).values(record),
    );
    return record;
  }

  async getWorkflow(id: string): Promise<WorkflowRecord | null> {
    const {workflows} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(workflows)
      .where(eq(workflows.id, id))
      .limit(1);
    return row ?? null;
  }

  async getWorkflowByTask(taskId: string): Promise<WorkflowRecord | null> {
    const {workflows} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(workflows)
      .where(eq(workflows.taskId, taskId))
      .limit(1);
    return row ?? null;
  }

  listWorkflows(): Promise<WorkflowRecord[]> {
    const {workflows} = this.ctx.tables;
    return this.ctx.db
      .select()
      .from(workflows)
      .where(isNull(workflows.taskId))
      .orderBy(asc(workflows.createdAt), sql`rowid`);
  }

  async updateWorkflow(id: string, changes: WorkflowChanges): Promise<boolean> {
    const {workflows} = this.ctx.tables;
    const updated = await this.ctx.transaction(db =>
      db
        .update(workflows)
        .set({...changes, updatedAt: new Date()})
        .where(eq(workflows.id, id))
        .returning({id: workflows.id}),
    );
    return updated.length > 0;
  }

  async deleteWorkflow(id: string): Promise<boolean> {
    const {workflows} = this.ctx.tables;
    // Its columns, agents, nodes and wires go with it, by their foreign keys.
    const deleted = await this.ctx.transaction(db =>
      db
        .delete(workflows)
        .where(eq(workflows.id, id))
        .returning({id: workflows.id}),
    );
    return deleted.length > 0;
  }

  copyWorkflow(id: string, copy: NewWorkflow): Promise<WorkflowRecord> {
    const {columns, workflowAgents, workflowNodes, wires} = this.ctx.tables;
    return this.ctx.transaction(async db => {
      const cols = await db
        .select()
        .from(columns)
        .where(eq(columns.workflowId, id))
        .orderBy(asc(columns.position));
      const agents = await db
        .select()
        .from(workflowAgents)
        .where(eq(workflowAgents.workflowId, id))
        .orderBy(asc(workflowAgents.position));
      const nodes = await db
        .select()
        .from(workflowNodes)
        .where(eq(workflowNodes.workflowId, id))
        .orderBy(asc(workflowNodes.createdAt), sql`rowid`);
      const links = await db
        .select()
        .from(wires)
        .where(eq(wires.workflowId, id))
        .orderBy(asc(wires.createdAt), sql`rowid`);
      // The copy's parts are named by the old ids, so they can find each
      // other.
      return this.write(db, copy, id, {
        columns: cols.map(column => ({
          ref: column.id,
          name: column.name,
          category: column.category,
          color: column.color,
        })),
        agents: agents.map(agent => ({
          ref: agent.id,
          name: agent.name,
          agent: agent.agent,
          mode: agent.mode,
          model: agent.model,
          effort: agent.effort,
          scope: agent.scope,
          instructions: agent.instructions,
          forkFrom: agent.forkFromAgentId,
        })),
        nodes: nodes.map(node => ({
          ref: node.id,
          kind: node.kind,
          type: node.type,
          config: node.config,
          x: node.x,
          y: node.y,
        })),
        wires: links.map(wire => ({
          from: wire.fromNodeId,
          port: wire.fromPort,
          to: wire.toNodeId,
        })),
      });
    });
  }

  seedWorkflow(
    name: string,
    shape: WorkflowShape,
  ): Promise<WorkflowRecord | null> {
    const {workflows} = this.ctx.tables;
    // Looking and making in one transaction, so two seeds at once make one.
    return this.ctx.transaction(async db => {
      const [saved] = await db
        .select({id: workflows.id})
        .from(workflows)
        .where(isNull(workflows.taskId))
        .limit(1);
      if (saved) return null;
      return this.write(db, {name, taskId: null}, null, shape);
    });
  }

  /** Writes a whole workflow inside the transaction `db` is part of. */
  private async write(
    db: Db,
    workflow: NewWorkflow,
    copiedFromId: string | null,
    shape: WorkflowShape,
  ): Promise<WorkflowRecord> {
    const {workflows, columns, workflowAgents, workflowNodes, wires} =
      this.ctx.tables;
    const record = {...this.record(workflow), copiedFromId};
    const at = record.createdAt;
    await db.insert(workflows).values(record);

    const ids = {
      column: new Map(shape.columns.map(c => [c.ref, randomUUID()])),
      agent: new Map(shape.agents.map(a => [a.ref, randomUUID()])),
      node: new Map(shape.nodes.map(n => [n.ref, randomUUID()])),
    };

    const madeColumns: ColumnRecord[] = shape.columns.map(
      ({ref, ...column}, index) => ({
        ...column,
        id: idOf(ids.column, ref, 'column'),
        workflowId: record.id,
        position: index + 1,
        createdAt: at,
        updatedAt: at,
      }),
    );
    if (madeColumns.length > 0) await db.insert(columns).values(madeColumns);

    const madeAgents: WorkflowAgentRecord[] = shape.agents.map(
      ({ref, forkFrom, ...agent}, index) => ({
        ...agent,
        id: idOf(ids.agent, ref, 'agent'),
        workflowId: record.id,
        position: index + 1,
        forkFromAgentId:
          forkFrom === null ? null : idOf(ids.agent, forkFrom, 'agent'),
        createdAt: at,
        updatedAt: at,
      }),
    );
    if (madeAgents.length > 0) {
      await db.insert(workflowAgents).values(madeAgents);
    }

    const madeNodes: WorkflowNodeRecord[] = shape.nodes.map(
      ({ref, config, ...node}) => ({
        ...node,
        id: idOf(ids.node, ref, 'node'),
        workflowId: record.id,
        config: remap(config, ids),
        createdAt: at,
        updatedAt: at,
      }),
    );
    if (madeNodes.length > 0) await db.insert(workflowNodes).values(madeNodes);

    const madeWires: WireRecord[] = shape.wires.map(wire => ({
      id: randomUUID(),
      workflowId: record.id,
      fromNodeId: idOf(ids.node, wire.from, 'node'),
      fromPort: wire.port,
      toNodeId: idOf(ids.node, wire.to, 'node'),
      createdAt: at,
      updatedAt: at,
    }));
    if (madeWires.length > 0) await db.insert(wires).values(madeWires);
    return record;
  }

  async countBoardsFrom(id: string): Promise<number> {
    const {workflows} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select({count: count()})
      .from(workflows)
      .where(and(eq(workflows.copiedFromId, id), isNotNull(workflows.taskId)));
    return row?.count ?? 0;
  }

  private record(workflow: NewWorkflow): WorkflowRecord {
    const now = new Date();
    return {
      id: randomUUID(),
      ...workflow,
      copiedFromId: null,
      createdAt: now,
      updatedAt: now,
    };
  }
}

function idOf(
  ids: Map<string, string>,
  ref: string,
  what: 'column' | 'agent' | 'node',
): string {
  const id = ids.get(ref);
  if (id === undefined) {
    throw new Error(
      `The workflow points at a ${what} "${ref}" it doesn't have.`,
    );
  }
  return id;
}

/**
 * A node's config with the columns and agents it names given their new ids.
 * One that names something the workflow doesn't have keeps the name, which
 * matches nothing.
 */
function remap(
  config: Record<string, unknown>,
  ids: {column: Map<string, string>; agent: Map<string, string>},
): Record<string, unknown> {
  const out: Record<string, unknown> = {...config};
  for (const [key, kind] of Object.entries(REF_KEYS)) {
    const value = out[key];
    if (typeof value === 'string') out[key] = ids[kind].get(value) ?? value;
  }
  return out;
}
