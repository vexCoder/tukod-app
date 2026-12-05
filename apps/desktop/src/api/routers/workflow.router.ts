import {COLUMN_COLORS, NODE_TYPES} from '@tukod/core';
import {z} from 'zod';
import {autoCompact} from '../trpc/inputs';
import {listen} from '../trpc/listen';
import {procedure, router} from '../trpc/procedure';

const byId = z.object({id: z.string()});

/** What a column is, apart from its name. */
const columnFields = {
  /** Not started (new work items land in the first such), started, or done. */
  category: z.enum(['unstarted', 'started', 'done']),
  /** How it shows, by name from the palette. */
  color: z.enum(COLUMN_COLORS),
};

/**
 * How a named agent runs. A setting left `null` is its coding agent's
 * default, from Settings.
 */
const agentFields = {
  /** The coding agent it runs on, like `claude-code`. */
  agent: z.string(),
  mode: z.string().nullable(),
  model: z.string().nullable(),
  effort: z.string().nullable(),
  /** One session per work item, or one for the whole task. */
  scope: z.enum(['item', 'task']),
  /** Its role, added to what every agent is told. */
  instructions: z.string(),
  /** When its conversations compact themselves, taken as each one starts. */
  autoCompact,
};

const config = z.record(z.string(), z.unknown());

/**
 * What the UI can ask of workflows: the saved ones tasks pick from, and the
 * columns, named agents, nodes and wires of any workflow, a task's board
 * among them. Each one hands off to WorkflowService.
 */
export const workflowRouter = router({
  listWorkflows: procedure.query(({ctx}) =>
    ctx.workflowService.listWorkflows(),
  ),
  /** A saved workflow or a board, whole. */
  getWorkflow: procedure
    .input(byId)
    .query(({ctx, input}) => ctx.workflowService.getWorkflow(input.id)),
  /** What is wrong with a workflow, errors first. None when it works. */
  problems: procedure
    .input(byId)
    .query(({ctx, input}) => ctx.workflowService.problems(input.id)),
  /** Every kind of node a workflow can have, for the palette and the inspector. */
  nodeTypes: procedure.query(() => Object.values(NODE_TYPES)),
  /** The id of each workflow or board changed other than from its editor, as by a chat. */
  watchChanges: procedure.subscription(async function* ({ctx, signal}) {
    yield* listen<string>(
      listener => ctx.workflowEvents.watch(listener),
      signal ?? new AbortController().signal,
    );
  }),
  /**
   * What a Send node tells its named agent, in the three parts it gets: as
   * the work item numbered `number` gets it, on a task's board.
   */
  previewSend: procedure
    .input(
      z.object({
        workflowId: z.string(),
        nodeId: z.string(),
        number: z.number().int().min(1).optional(),
      }),
    )
    .query(({ctx, input}) =>
      ctx.agentSessionService.previewSend(
        input.workflowId,
        input.nodeId,
        input.number,
      ),
    ),
  /** A new one with only its Start and End. */
  createWorkflow: procedure
    .input(z.object({name: z.string()}))
    .mutation(({ctx, input}) => ctx.workflowService.createWorkflow(input.name)),
  renameWorkflow: procedure
    .input(z.object({id: z.string(), name: z.string()}))
    .mutation(({ctx, input}) =>
      ctx.workflowService.renameWorkflow(input.id, input.name),
    ),
  removeWorkflow: procedure
    .input(byId)
    .mutation(({ctx, input}) => ctx.workflowService.removeWorkflow(input.id)),
  /** A new saved workflow copied from this one: "<its name> copy" unless named. */
  duplicateWorkflow: procedure
    .input(z.object({id: z.string(), name: z.string().optional()}))
    .mutation(({ctx, input}) =>
      ctx.workflowService.duplicateWorkflow(input.id, input.name),
    ),

  columns: router({
    /** At the right end. What isn't given is a started gray column. */
    addColumn: procedure
      .input(
        z.object({
          workflowId: z.string(),
          name: z.string(),
          ...z.object(columnFields).partial().shape,
        }),
      )
      .mutation(({ctx, input: {workflowId, ...column}}) =>
        ctx.workflowService.addColumn(workflowId, column),
      ),
    updateColumn: procedure
      .input(
        z.object({
          id: z.string(),
          name: z.string().optional(),
          ...z.object(columnFields).partial().shape,
        }),
      )
      .mutation(({ctx, input: {id, ...edit}}) =>
        ctx.workflowService.updateColumn(id, edit),
      ),
    /** To this place, 1 being the left end; the others close up. */
    moveColumn: procedure
      .input(z.object({id: z.string(), to: z.number().int()}))
      .mutation(({ctx, input}) =>
        ctx.workflowService.moveColumn(input.id, input.to),
      ),
    /** One with work items in it stays. */
    removeColumn: procedure
      .input(byId)
      .mutation(({ctx, input}) => ctx.workflowService.removeColumn(input.id)),
  }),

  agents: router({
    /** At the end of the list. What isn't given is Claude Code in auto, one per work item. */
    addAgent: procedure
      .input(
        z.object({
          workflowId: z.string(),
          name: z.string(),
          ...z.object(agentFields).partial().shape,
        }),
      )
      .mutation(({ctx, input: {workflowId, ...agent}}) =>
        ctx.workflowService.addAgent(workflowId, agent),
      ),
    updateAgent: procedure
      .input(
        z.object({
          id: z.string(),
          name: z.string().optional(),
          ...z.object(agentFields).partial().shape,
        }),
      )
      .mutation(({ctx, input: {id, ...edit}}) =>
        ctx.workflowService.updateAgent(id, edit),
      ),
    removeAgent: procedure
      .input(byId)
      .mutation(({ctx, input}) => ctx.workflowService.removeAgent(input.id)),
  }),

  nodes: router({
    /** Of a type the workflow can have; Start and End are always there. */
    addNode: procedure
      .input(
        z.object({
          workflowId: z.string(),
          type: z.string(),
          x: z.number().finite(),
          y: z.number().finite(),
          config: config.optional(),
        }),
      )
      .mutation(({ctx, input: {workflowId, ...node}}) =>
        ctx.workflowService.addNode(workflowId, node),
      ),
    /** Moves it, or lays settings over the ones it has. */
    updateNode: procedure
      .input(
        z.object({
          id: z.string(),
          x: z.number().finite().optional(),
          y: z.number().finite().optional(),
          config: config.optional(),
        }),
      )
      .mutation(({ctx, input: {id, ...edit}}) =>
        ctx.workflowService.updateNode(id, edit),
      ),
    /** With its wires. Start and End stay. */
    removeNode: procedure
      .input(byId)
      .mutation(({ctx, input}) => ctx.workflowService.removeNode(input.id)),
  }),

  wires: router({
    /** From a node's way out to another node; nothing goes into an event. */
    addWire: procedure
      .input(
        z.object({
          workflowId: z.string(),
          fromNodeId: z.string(),
          fromPort: z.enum(['out', 'true', 'false']),
          toNodeId: z.string(),
        }),
      )
      .mutation(({ctx, input: {workflowId, ...wire}}) =>
        ctx.workflowService.addWire(workflowId, wire),
      ),
    removeWire: procedure
      .input(byId)
      .mutation(({ctx, input}) => ctx.workflowService.removeWire(input.id)),
  }),
});
