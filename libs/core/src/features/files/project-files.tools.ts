import {type AgentTool, defineTool} from '@tukod/infra-agent';
import type {EnvFile} from '@tukod/infra-db';
import {
  envLines,
  isLineName,
  withLine,
  withNewLine,
  withoutLine,
} from '@tukod/tool-env';
import {z} from 'zod';
import type {ProjectEvents} from '../projects/project-events';
import type {EnvService} from './env.service';
import {
  DefaultReadOnlyError,
  EnvFileError,
  LineNameError,
  NotAnEnvFileError,
} from './files.errors';
import type {ProjectFileService, VersionSource} from './project-file.service';
import type {TaskFilesService} from './task-files.service';

/** What the tools for envs and files work through. */
export interface ProjectFilesToolServices {
  envService: EnvService;
  projectFileService: ProjectFileService;
  taskFilesService: TaskFilesService;
  projectEvents: ProjectEvents;
}

const envName = z.string().describe('The env, by name, as list_envs gives it.');
const filePath = z.string().describe('The file, by its path in list_envs.');
const versionName = z.string().describe('The version, by name.');
const upload = z
  .string()
  .optional()
  .describe('The full path of a file on this computer to take it from.');
const text = z.string().optional().describe('What it says, as text.');

/**
 * The tools a project's chat keeps its envs and files with, as the person
 * does on their pages. Default is only ever read, and what is in an env is
 * told by the names of its lines, not their values.
 */
export function projectFilesTools(
  {
    envService,
    projectFileService,
    taskFilesService,
    projectEvents,
  }: ProjectFilesToolServices,
  projectId: string,
): AgentTool[] {
  /** Tells whoever watches, once the change is made. */
  const changed = async (change: Promise<unknown>): Promise<string> => {
    await change;
    projectEvents.changed(projectId);
    return 'Done.';
  };
  const envId = async (env: string) =>
    (await taskFilesService.idsOf(projectId, {env})).envId ?? null;
  /** One of the envs added: Default can't be changed. */
  const ownEnv = async (env: string) => {
    const id = await envId(env);
    if (id === null) throw new DefaultReadOnlyError();
    return id;
  };
  const versionOf = async (path: string, version: string) => {
    const {files = []} = await taskFilesService.idsOf(projectId, {
      files: [{path, version}],
    });
    const [found] = files;
    if (!found) throw new EnvFileError(path);
    return found;
  };
  const ownVersion = async (path: string, version: string) => {
    const {versionId} = await versionOf(path, version);
    if (versionId === null) throw new DefaultReadOnlyError();
    return versionId;
  };
  return [
    defineTool({
      name: 'add_env',
      description:
        "Adds an env: a .env the project's tasks can have in place of the project's own, which is Default. It starts as a copy of another, or with the text given, or empty.",
      input: z.object({
        name: z.string(),
        copy_of: z
          .string()
          .optional()
          .describe('The env it starts as a copy of, by name, like Default.'),
        text: z.string().optional().describe('A whole .env to start with.'),
      }),
      run: async ({name, copy_of: of, text: whole}) =>
        changed(
          envService.addEnv(projectId, {
            name,
            ...(of !== undefined && {copyOf: await envId(of)}),
            ...(whole !== undefined && {text: whole}),
          }),
        ),
    }),
    defineTool({
      name: 'read_env',
      description:
        'The names of the lines in an env, for each .env file it has. Never their values.',
      input: z.object({env: envName}),
      run: async ({env}) => {
        const files = await envService.readEnv(projectId, await envId(env));
        if (files.length === 0) return 'It has no .env file.';
        return files
          .map(({path, text: whole}) => {
            const names = envLines(whole).map(({name}) => name);
            return `- ${path}: ${names.join(', ') || 'empty'}`;
          })
          .join('\n');
      },
    }),
    defineTool({
      name: 'update_env',
      description:
        "Renames an env, or sets and removes lines of it; the rest stays. The tasks that have it get it in their folders at once. Default can't be changed here.",
      input: z.object({
        env: envName,
        new_name: z.string().optional(),
        set: z
          .array(z.object({name: z.string(), value: z.string()}))
          .optional()
          .describe('Lines to add, or to give another value.'),
        remove: z
          .array(z.string())
          .optional()
          .describe('The names of lines to take out.'),
        file: z
          .string()
          .optional()
          .describe(
            'Which of its .env files the lines are in, by path. Without it, its first. One it does not have yet is added.',
          ),
      }),
      run: async ({env, new_name: newName, set = [], remove = [], file}) => {
        const id = await ownEnv(env);
        const wrong = set.find(({name}) => !isLineName(name));
        if (wrong) throw new LineNameError(wrong.name);
        if (set.length > 0 || remove.length > 0) {
          const files = await envService.readEnv(projectId, id);
          await envService.saveEnv(id, edited(files, file, set, remove));
        }
        return changed(
          newName === undefined
            ? Promise.resolve()
            : envService.renameEnv(id, newName),
        );
      },
    }),
    defineTool({
      name: 'remove_env',
      description:
        "Removes an env for good, once the person asks for it. Refused while a task that isn't archived has it.",
      input: z.object({env: envName}),
      run: async ({env}) => changed(envService.removeEnv(await ownEnv(env))),
    }),
    defineTool({
      name: 'add_file',
      description:
        "Adds a file git ignores, like a key or a certificate, to the ones each new task gets in its folder at the same path. Default is the project's own file there; it doesn't have to be there yet. A .env file is an env's instead.",
      input: z.object({
        path: z.string().describe("Its path from the project's folder."),
      }),
      run: ({path}) => changed(projectFileService.addFile(projectId, path)),
    }),
    defineTool({
      name: 'remove_file',
      description:
        "Takes a file off that list, and deletes its versions for good, once the person asks for it. The project's own file stays.",
      input: z.object({path: filePath}),
      run: async ({path}) =>
        changed(
          projectFileService.removeFile(
            (await versionOf(path, 'Default')).fileId,
          ),
        ),
    }),
    defineTool({
      name: 'add_file_version',
      description:
        "Adds a version of a file that tasks can have in place of the project's own. Give one of copy_of, upload and text.",
      input: z.object({
        path: filePath,
        name: z.string().describe("The new version's name."),
        copy_of: z
          .string()
          .optional()
          .describe('The version it is a copy of, by name, like Default.'),
        upload,
        text,
      }),
      run: async ({path, name, copy_of: of, ...given}) => {
        const {fileId, versionId} = await versionOf(path, of ?? 'Default');
        const source = sourceOf(given) ?? {copyOf: versionId};
        return changed(projectFileService.addVersion(fileId, name, source));
      },
    }),
    defineTool({
      name: 'update_file_version',
      description:
        "Renames a version of a file, or replaces what is in it with an upload or text. The tasks that have it get it in their folders at once. Default can't be changed here.",
      input: z.object({
        path: filePath,
        version: versionName,
        new_name: z.string().optional(),
        upload,
        text,
      }),
      run: async ({path, version, new_name: newName, ...given}) => {
        const id = await ownVersion(path, version);
        const source = sourceOf(given);
        if (source) await projectFileService.saveVersion(id, source);
        return changed(
          newName === undefined
            ? Promise.resolve()
            : projectFileService.renameVersion(id, newName),
        );
      },
    }),
    defineTool({
      name: 'remove_file_version',
      description:
        "Removes a version of a file for good, once the person asks for it. Refused while a task that isn't archived has it.",
      input: z.object({path: filePath, version: versionName}),
      run: async ({path, version}) =>
        changed(
          projectFileService.removeVersion(await ownVersion(path, version)),
        ),
    }),
  ];
}

/** The upload or the text given, if either is. */
function sourceOf({
  upload: from,
  text: said,
}: {
  upload?: string | undefined;
  text?: string | undefined;
}): Exclude<VersionSource, {copyOf: string | null}> | null {
  if (from !== undefined) return {upload: from};
  return said === undefined ? null : {text: said};
}

/** The env's files, with the lines set and removed in one of them. */
function edited(
  files: readonly EnvFile[],
  path: string | undefined,
  set: ReadonlyArray<{name: string; value: string}>,
  remove: readonly string[],
): EnvFile[] {
  const at = path ?? files[0]?.path ?? '.env';
  let text = files.find(file => file.path === at)?.text;
  if (text === undefined && set.length === 0) throw new NotAnEnvFileError(at);
  text ??= '';
  const placeOf = (name: string) =>
    envLines(text ?? '').findIndex(line => line.name === name);
  for (const name of remove) {
    for (let line = placeOf(name); line >= 0; line = placeOf(name)) {
      text = withoutLine(text, line);
    }
  }
  for (const line of set) {
    const place = placeOf(line.name);
    text = place < 0 ? withNewLine(text, line) : withLine(text, place, line);
  }
  const file = {path: at, text};
  return files.some(other => other.path === at)
    ? files.map(other => (other.path === at ? file : other))
    : [...files, file];
}
