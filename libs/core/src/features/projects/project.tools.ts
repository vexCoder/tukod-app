import {defineTool, type AgentTool} from '@tukod/infra-agent';
import {z} from 'zod';
import type {FactService} from './fact.service';
import type {ProjectService} from './project.service';
import {TagNotFoundError} from './tag.errors';
import type {TagService} from './tag.service';

/** What the project's tools work through. */
export interface ProjectToolServices {
  projectService: ProjectService;
  factService: FactService;
  tagService: TagService;
}

/** The ids of the project's tags with these names. */
async function tagIds(
  services: ProjectToolServices,
  projectId: string,
  names: string[],
): Promise<string[]> {
  const tags = await services.tagService.listTags(projectId);
  return names.map(name => {
    const tag = tags.find(t => t.name === name);
    if (!tag) throw new TagNotFoundError(name);
    return tag.id;
  });
}

async function tagId(
  services: ProjectToolServices,
  projectId: string,
  name: string,
): Promise<string> {
  const [id] = await tagIds(services, projectId, [name]);
  return id as string;
}

/** The tools of a project's session. Each one can only touch that project. */
export function projectTools(
  services: ProjectToolServices,
  projectId: string,
): AgentTool[] {
  return [
    defineTool({
      name: 'get_project_details',
      description:
        "The project's facts, rules and tags as they are now. The ones you were given at the start may have changed since.",
      input: z.object({}),
      run: () => services.projectService.describeProject(projectId),
    }),
    defineTool({
      name: 'set_fact',
      description:
        'Adds a fact about the project, or replaces the one with the same key. The key is lower-case words joined by dots, and its first part is the section: project.about (what the project is, in a sentence or two, shown under its name), glance.language, command.serve, folder.infra-db, rule.no-xero. A rule every agent must follow is a fact in the rule section. Its label is only a short name, its value says it in full. One fact per thing: never gather several into one fact, like the whole stack in one; give each its own key, like glance.language and glance.framework.',
      input: z.object({
        key: z.string(),
        label: z
          .string()
          .describe(
            'Its short name, 2 to 5 words, never a sentence: like Language, Run HQ locally or No Xero calls. A folder fact is labelled by its path.',
          ),
        value: z
          .string()
          .describe(
            'The fact in full. For a rule, the rule and then why; for a command, what to run and how, with each command in backticks.',
          ),
        tags: z
          .array(z.string())
          .optional()
          .describe("Names of the project's tags this fact is about."),
      }),
      run: async ({key, label, value, tags = []}) =>
        services.factService.setFact(projectId, {
          key,
          label,
          value,
          tagIds: await tagIds(services, projectId, tags),
        }),
    }),
    defineTool({
      name: 'remove_fact',
      description: 'Removes the fact with this key.',
      input: z.object({key: z.string()}),
      run: ({key}) => services.factService.removeFact(projectId, key),
    }),
    defineTool({
      name: 'add_tag',
      description:
        'Adds a tag, a name for a part of the project that facts and work can be about.',
      input: z.object({name: z.string()}),
      run: ({name}) => services.tagService.addTag(projectId, name),
    }),
    defineTool({
      name: 'rename_tag',
      description: 'Renames a tag. Facts keep it.',
      input: z.object({name: z.string(), newName: z.string()}),
      run: async ({name, newName}) =>
        services.tagService.renameTag(
          await tagId(services, projectId, name),
          newName,
        ),
    }),
    defineTool({
      name: 'remove_tag',
      description: 'Removes a tag, and takes it off every fact.',
      input: z.object({name: z.string()}),
      run: async ({name}) =>
        services.tagService.removeTag(await tagId(services, projectId, name)),
    }),
  ];
}
