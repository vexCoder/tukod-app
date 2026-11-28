import {z} from 'zod';
import {procedure, router} from '../trpc/procedure';

const projectInput = z.object({
  folder: z.string(),
  baseBranch: z.string(),
  name: z.string().optional(),
});

/** What the UI can ask of projects. Each one hands off to ProjectService. */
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
});
