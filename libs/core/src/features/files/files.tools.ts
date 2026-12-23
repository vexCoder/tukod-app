import {z} from 'zod';
import type {NamedTaskFiles} from './task-files.service';

/** What a tool takes to give a task an env and versions of files, by name. */
export const taskFilesShape = {
  env: z
    .string()
    .optional()
    .describe(
      "The env the task's folder has as its .env, by name, as list_envs gives them. Default is the project's own .env.",
    ),
  files: z
    .array(
      z.object({
        path: z.string().describe('The file, by its path in list_envs.'),
        version: z.string().describe('Its version, by name.'),
      }),
    )
    .optional()
    .describe(
      "Versions of the project's files the task's folder has in place of Default, the project's own.",
    ),
} satisfies Record<keyof NamedTaskFiles, z.ZodType>;

export const LIST_ENVS =
  "The project's envs, and the files git ignores that its tasks get, each with its versions, by name only.";
