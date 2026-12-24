import {defineTool, type AgentTool} from '@tukod/infra-agent';
import {z} from 'zod';
import type {FactService} from './fact.service';
import type {ProjectEvents} from './project-events';
import type {ProjectService} from './project.service';
import {LabelNotFoundError} from './label.errors';
import type {LabelService} from './label.service';

/** What the project's tools work through. */
export interface ProjectToolServices {
  projectService: ProjectService;
  factService: FactService;
  labelService: LabelService;
  projectEvents: ProjectEvents;
}

/** The ids of the project's labels with these names. */
async function labelIds(
  services: ProjectToolServices,
  projectId: string,
  names: string[],
): Promise<string[]> {
  const labels = await services.labelService.listLabels(projectId);
  return names.map(name => {
    const label = labels.find(t => t.name === name);
    if (!label) throw new LabelNotFoundError(name);
    return label.id;
  });
}

async function labelId(
  services: ProjectToolServices,
  projectId: string,
  name: string,
): Promise<string> {
  const [id] = await labelIds(services, projectId, [name]);
  return id as string;
}

/** The tools of a project's session. Each one can only touch that project. */
export function projectTools(
  services: ProjectToolServices,
  projectId: string,
): AgentTool[] {
  /** Tells whoever watches, once the change is made. */
  const changed = async <T>(change: Promise<T>): Promise<T> => {
    const made = await change;
    services.projectEvents.changed(projectId);
    return made;
  };
  return [
    defineTool({
      name: 'get_project_details',
      description:
        "The project's facts, rules and labels as they are now. The ones you were given at the start may have changed since.",
      input: z.object({}),
      run: () => services.projectService.describeProject(projectId),
    }),
    defineTool({
      name: 'set_fact',
      description:
        "Adds a fact about the project, or replaces the one with the same key. The key is lower-case words joined by dots, and its first part is the section: project.about (what the project is, in a sentence or two, shown under its name), glance.language, command.serve, folder.infra-db, rule.no-xero, people.will. A rule every agent must follow is a fact in the rule section. Its label is only a short name, its value says it in full. One fact per thing: never gather several into one fact. In the stack (glance), each fact is one piece of it: the label says what kind of piece, in the singular, and the value names that one piece with its version, nothing more, like Language: TypeScript, Runtime: Node 26, Framework: NestJS 10, Database: Postgres 16. Two of a kind are two facts with the same label and their own keys, like glance.database-postgres and glance.database-mongo, each labelled Database. What a piece is used for, or how to use it, is a rule or another fact, not part of the stack. A person who works on the project is a fact in the people section: labelled by their name, its value what they do and who to ask for what. Write only what the person said or the project's files say about them, and nothing private.",
      input: z.object({
        key: z.string(),
        label: z
          .string()
          .describe(
            'Its short name, 2 to 5 words, never a sentence: like Language or No Xero calls. A stack fact is labelled by the kind of piece, in the singular: like Language, Runtime, Framework, Database, Queue. A folder fact is labelled by its path. A command fact is labelled by the command itself, as typed in a terminal, without backticks: like pnpm dev, cargo build --release or npx nx serve link-hq-be.',
          ),
        value: z
          .string()
          .describe(
            'The fact in full. For a rule, the rule and then why; for a command, what it does and when to run it, like what must be running first, with any other command in backticks.',
          ),
        labels: z
          .array(z.string())
          .optional()
          .describe("Names of the project's labels this fact is about."),
      }),
      run: async ({key, label, value, labels = []}) =>
        changed(
          services.factService.setFact(projectId, {
            key,
            label,
            value,
            labelIds: await labelIds(services, projectId, labels),
          }),
        ),
    }),
    defineTool({
      name: 'remove_fact',
      description: 'Removes the fact with this key.',
      input: z.object({key: z.string()}),
      run: ({key}) => changed(services.factService.removeFact(projectId, key)),
    }),
    defineTool({
      name: 'add_label',
      description:
        'Adds a label, a name for a part of the project that facts and work can be about.',
      input: z.object({name: z.string()}),
      run: ({name}) => changed(services.labelService.addLabel(projectId, name)),
    }),
    defineTool({
      name: 'rename_label',
      description: 'Renames a label. Facts keep it.',
      input: z.object({name: z.string(), newName: z.string()}),
      run: async ({name, newName}) =>
        changed(
          services.labelService.renameLabel(
            await labelId(services, projectId, name),
            newName,
          ),
        ),
    }),
    defineTool({
      name: 'remove_label',
      description: 'Removes a label, and takes it off every fact.',
      input: z.object({name: z.string()}),
      run: async ({name}) =>
        changed(
          services.labelService.removeLabel(
            await labelId(services, projectId, name),
          ),
        ),
    }),
  ];
}
