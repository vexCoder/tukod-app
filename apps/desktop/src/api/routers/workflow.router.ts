import {z} from 'zod';
import {procedure, router} from '../trpc/procedure';

const byId = z.object({id: z.string()});

/**
 * A built-in action a column or transition runs. Names, branches, commands
 * and prompts can use fill-ins, like `tukod/{task.key}-W{item.number}`.
 */
const action = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('create_branch'),
    name: z.string(),
    from: z.string(),
  }),
  z.object({
    type: z.literal('create_worktree'),
    name: z.string(),
    from: z.string(),
  }),
  z.object({type: z.literal('merge'), into: z.string()}),
  z.object({type: z.literal('remove_worktree')}),
  z.object({type: z.literal('remove_branch'), name: z.string()}),
  z.object({type: z.literal('approve')}),
  z.object({type: z.literal('send_prompt'), text: z.string()}),
  // Gates.
  /** `null` runs nothing, and passes. */
  z.object({type: z.literal('run_check'), command: z.string().nullable()}),
  z.object({type: z.literal('no_uncommitted_changes')}),
  z.object({type: z.literal('has_branch')}),
  z.object({type: z.literal('has_worktree')}),
  z.object({type: z.literal('test_cases_passed')}),
  z.object({type: z.literal('questions_answered')}),
]);
const actions = z.array(action);

/** What a column is, apart from its name. */
const columnFields = {
  x: z.number().finite(),
  y: z.number().finite(),
  kind: z.enum(['agent', 'manual']),
  category: z.enum(['unstarted', 'started', 'done']),
  prompt: z.string(),
  canEdit: z.boolean(),
  freshSession: z.boolean(),
  onEnter: actions,
  onLeave: actions,
};

/** What a transition is, apart from the columns it joins. */
const transitionFields = {
  name: z.string(),
  trigger: z.enum(['manual', 'agent_finished', 'auto']),
  prompt: z.string(),
  formLabel: z.string().nullable(),
  before: actions,
  after: actions,
};

/**
 * What the UI can ask of workflows: the saved ones tasks pick from, and the
 * columns and transitions of any workflow, a task's board among them. Each
 * one hands off to WorkflowService.
 */
export const workflowRouter = router({
  listWorkflows: procedure.query(({ctx}) =>
    ctx.workflowService.listWorkflows(),
  ),
  /** A saved workflow or a board, with its columns and transitions. */
  getWorkflow: procedure
    .input(byId)
    .query(({ctx, input}) => ctx.workflowService.getWorkflow(input.id)),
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

  columns: router({
    /** At the right end. What isn't given is a manual, started column. */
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
    /** With its transitions. One with work items in it stays. */
    removeColumn: procedure
      .input(byId)
      .mutation(({ctx, input}) => ctx.workflowService.removeColumn(input.id)),
  }),

  transitions: router({
    /** One way, between two of the workflow's columns. */
    addTransition: procedure
      .input(
        z.object({
          workflowId: z.string(),
          fromColumnId: z.string(),
          toColumnId: z.string(),
          ...z.object(transitionFields).partial().shape,
        }),
      )
      .mutation(({ctx, input: {workflowId, ...transition}}) =>
        ctx.workflowService.addTransition(workflowId, transition),
      ),
    updateTransition: procedure
      .input(
        z.object({
          id: z.string(),
          ...z.object(transitionFields).partial().shape,
        }),
      )
      .mutation(({ctx, input: {id, ...edit}}) =>
        ctx.workflowService.updateTransition(id, edit),
      ),
    removeTransition: procedure
      .input(byId)
      .mutation(({ctx, input}) =>
        ctx.workflowService.removeTransition(input.id),
      ),
  }),
});
