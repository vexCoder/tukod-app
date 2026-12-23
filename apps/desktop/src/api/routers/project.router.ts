import {z} from 'zod';
import {listen} from '../trpc/listen';
import {procedure, router} from '../trpc/procedure';

const projectInput = z.object({
  folder: z.string(),
  /** Where tasks start without a word from the agent; the repo's branch when left out. */
  baseBranch: z.string().optional(),
  name: z.string().optional(),
  /** Short and unique, like TUK. Made from the name when left out. */
  key: z.string().optional(),
  /** Other folders its agents may work in, in order. */
  folders: z.array(z.string()).optional(),
});

/**
 * What the UI can ask of projects and their details: facts, rules among them,
 * and tags. Each one hands off to its service.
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
  /** Changes what is given: its name, its other folders, or both. */
  updateProject: procedure
    .input(
      z.object({
        id: z.string(),
        name: z.string().optional(),
        /** Other folders its agents may work in, in order, replacing the old. */
        folders: z.array(z.string()).optional(),
      }),
    )
    .mutation(({ctx, input: {id, ...edit}}) =>
      ctx.projectService.updateProject(id, edit),
    ),
  /**
   * Forgets the project: each of its tasks is removed with its folders, and
   * its chats go. Its own folder, repo and branches are left as they are.
   */
  removeProject: procedure
    .input(z.object({id: z.string()}))
    .mutation(({ctx, input}) => ctx.projectService.removeProject(input.id)),

  /** The id of each project whose facts or tags an agent changed. */
  watchChanges: procedure.subscription(async function* ({ctx, signal}) {
    yield* listen<string>(
      listener => ctx.projectEvents.watch(listener),
      signal ?? new AbortController().signal,
    );
  }),

  /** What its .env files connect to on other computers: names, never what they are set to. */
  envLogins: router({
    listLogins: procedure
      .input(z.object({projectId: z.string()}))
      .query(({ctx, input}) => ctx.envLoginService.listLogins(input.projectId)),
    pickLogins: procedure
      .input(
        z.object({
          projectId: z.string(),
          picks: z.array(
            z.object({
              name: z.string(),
              choice: z.enum(['leave_out', 'local', 'allow']),
              /** What goes in its place, for `local`. */
              local: z.string().nullable(),
            }),
          ),
        }),
      )
      .mutation(({ctx, input: {projectId, picks}}) =>
        ctx.envLoginService.pickLogins(projectId, picks),
      ),
  }),

  facts: router({
    listFacts: procedure
      .input(z.object({projectId: z.string()}))
      .query(({ctx, input}) => ctx.factService.listFacts(input.projectId)),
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
