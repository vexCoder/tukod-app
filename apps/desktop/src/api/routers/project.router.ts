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
 * and labels. Each one hands off to its service.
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

  /** The id of each project whose facts or labels an agent changed. */
  watchChanges: procedure.subscription(async function* ({ctx, signal}) {
    yield* listen<string>(
      listener => ctx.projectEvents.watch(listener),
      signal ?? new AbortController().signal,
    );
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
          labelIds: z.array(z.string()).optional(),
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

  labels: router({
    listLabels: procedure
      .input(z.object({projectId: z.string()}))
      .query(({ctx, input}) => ctx.labelService.listLabels(input.projectId)),
    addLabel: procedure
      .input(z.object({projectId: z.string(), name: z.string()}))
      .mutation(({ctx, input}) =>
        ctx.labelService.addLabel(input.projectId, input.name),
      ),
    renameLabel: procedure
      .input(z.object({id: z.string(), name: z.string()}))
      .mutation(({ctx, input}) =>
        ctx.labelService.renameLabel(input.id, input.name),
      ),
    removeLabel: procedure
      .input(z.object({id: z.string()}))
      .mutation(({ctx, input}) => ctx.labelService.removeLabel(input.id)),
  }),

  /** The .env files its tasks can have: its own, Default, and the ones added. */
  envs: router({
    /** Without Default, and without what is in them. */
    listEnvs: procedure
      .input(z.object({projectId: z.string()}))
      .query(({ctx, input}) => ctx.envService.listEnvs(input.projectId)),
    /** What is in one: `null` for Default. */
    readEnv: procedure
      .input(z.object({projectId: z.string(), id: z.string().nullable()}))
      .query(({ctx, input}) =>
        ctx.envService.readEnv(input.projectId, input.id),
      ),
    addEnv: procedure
      .input(
        z.object({
          projectId: z.string(),
          name: z.string(),
          /** The env to copy, `null` for Default. */
          copyOf: z.string().nullable().optional(),
          /** What its .env says, for one that isn't a copy. */
          text: z.string().optional(),
        }),
      )
      .mutation(({ctx, input: {projectId, ...env}}) =>
        ctx.envService.addEnv(projectId, env),
      ),
    renameEnv: procedure
      .input(z.object({id: z.string(), name: z.string()}))
      .mutation(({ctx, input}) =>
        ctx.envService.renameEnv(input.id, input.name),
      ),
    saveEnv: procedure
      .input(
        z.object({
          id: z.string(),
          files: z.array(z.object({path: z.string(), text: z.string()})),
        }),
      )
      .mutation(({ctx, input}) =>
        ctx.envService.saveEnv(input.id, input.files),
      ),
    removeEnv: procedure
      .input(z.object({id: z.string()}))
      .mutation(({ctx, input}) => ctx.envService.removeEnv(input.id)),
  }),

  /** The files git ignores that its tasks get too, with their versions. */
  files: router({
    listFiles: procedure
      .input(z.object({projectId: z.string()}))
      .query(({ctx, input}) =>
        ctx.projectFileService.listFiles(input.projectId),
      ),
    addFile: procedure
      .input(z.object({projectId: z.string(), path: z.string()}))
      .mutation(({ctx, input}) =>
        ctx.projectFileService.addFile(input.projectId, input.path),
      ),
    removeFile: procedure
      .input(z.object({id: z.string()}))
      .mutation(({ctx, input}) => ctx.projectFileService.removeFile(input.id)),
    addVersion: procedure
      .input(
        z.object({
          fileId: z.string(),
          name: z.string(),
          source: z.union([
            z.object({copyOf: z.string().nullable()}),
            z.object({upload: z.string()}),
          ]),
        }),
      )
      .mutation(({ctx, input: {fileId, name, source}}) =>
        ctx.projectFileService.addVersion(fileId, name, source),
      ),
    renameVersion: procedure
      .input(z.object({id: z.string(), name: z.string()}))
      .mutation(({ctx, input}) =>
        ctx.projectFileService.renameVersion(input.id, input.name),
      ),
    saveVersion: procedure
      .input(
        z.object({
          id: z.string(),
          content: z.union([
            z.object({upload: z.string()}),
            z.object({text: z.string()}),
          ]),
        }),
      )
      .mutation(({ctx, input}) =>
        ctx.projectFileService.saveVersion(input.id, input.content),
      ),
    /** What is in one: `null` for Default, the project's own. */
    readVersion: procedure
      .input(z.object({fileId: z.string(), id: z.string().nullable()}))
      .query(({ctx, input}) =>
        ctx.projectFileService.readVersion(input.fileId, input.id),
      ),
    removeVersion: procedure
      .input(z.object({id: z.string()}))
      .mutation(({ctx, input}) =>
        ctx.projectFileService.removeVersion(input.id),
      ),
  }),
});
