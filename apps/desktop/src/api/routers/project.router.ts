import {z} from 'zod';
import {procedure, router} from '../trpc/procedure';

const projectInput = z.object({
  folder: z.string(),
  baseBranch: z.string(),
  name: z.string().optional(),
});

/**
 * What the UI can ask of projects and their details: facts, rules and tags.
 * Each one hands off to its service.
 */
export const projectRouter = router({
  inspectFolder: procedure
    .input(z.object({folder: z.string()}))
    .query(({ctx, input}) => ctx.projectService.inspectFolder(input.folder)),
  addProject: procedure
    .input(projectInput)
    .mutation(({ctx, input}) => ctx.projectService.addProject(input)),
  createProject: procedure
    .input(projectInput)
    .mutation(({ctx, input}) => ctx.projectService.createProject(input)),
  listProjects: procedure.query(({ctx}) => ctx.projectService.listProjects()),
  getProject: procedure
    .input(z.object({id: z.string()}))
    .query(({ctx, input}) => ctx.projectService.getProject(input.id)),

  facts: router({
    setFact: procedure
      .input(
        z.object({
          projectId: z.string(),
          key: z.string(),
          label: z.string(),
          value: z.string(),
          tagIds: z.array(z.string()).optional(),
        }),
      )
      .mutation(({ctx, input: {projectId, ...fact}}) =>
        ctx.factService.setFact(projectId, fact),
      ),
    removeFact: procedure
      .input(z.object({projectId: z.string(), key: z.string()}))
      .mutation(({ctx, input}) =>
        ctx.factService.removeFact(input.projectId, input.key),
      ),
  }),

  rules: router({
    listRules: procedure
      .input(z.object({projectId: z.string()}))
      .query(({ctx, input}) => ctx.ruleService.listRules(input.projectId)),
    addRule: procedure
      .input(
        z.object({projectId: z.string(), text: z.string(), why: z.string()}),
      )
      .mutation(({ctx, input: {projectId, ...rule}}) =>
        ctx.ruleService.addRule(projectId, rule),
      ),
    updateRule: procedure
      .input(
        z.object({
          id: z.string(),
          text: z.string().optional(),
          why: z.string().optional(),
        }),
      )
      .mutation(({ctx, input: {id, ...rule}}) =>
        ctx.ruleService.updateRule(id, rule),
      ),
    removeRule: procedure
      .input(z.object({id: z.string()}))
      .mutation(({ctx, input}) => ctx.ruleService.removeRule(input.id)),
  }),

  tags: router({
    listTags: procedure
      .input(z.object({projectId: z.string()}))
      .query(({ctx, input}) => ctx.tagService.listTags(input.projectId)),
    addTag: procedure
      .input(z.object({projectId: z.string(), name: z.string()}))
      .mutation(({ctx, input}) =>
        ctx.tagService.addTag(input.projectId, input.name),
      ),
    renameTag: procedure
      .input(z.object({id: z.string(), name: z.string()}))
      .mutation(({ctx, input}) =>
        ctx.tagService.renameTag(input.id, input.name),
      ),
    removeTag: procedure
      .input(z.object({id: z.string()}))
      .mutation(({ctx, input}) => ctx.tagService.removeTag(input.id)),
  }),
});
