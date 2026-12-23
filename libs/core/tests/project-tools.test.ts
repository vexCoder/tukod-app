import type {AgentTool} from '@tukod/infra-agent';
import {openDatabase, type Database} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it} from 'vite-plus/test';
import {servicesFor} from './services';
import {
  boardTools,
  FactNotFoundError,
  projectFilesTools,
  projectTools,
  taskTools,
  workflowTools,
  TagNotFoundError,
} from '../src/index';

let db: Database;
let services: ReturnType<typeof servicesFor>;
let projectId: string;
let tools: AgentTool[];

/** Runs a project tool the way the agent would, input checked first. */
function call(name: string, input: Record<string, unknown>): Promise<unknown> {
  const tool = tools.find(t => t.name === name);
  if (!tool) throw new Error(`No tool ${name}`);
  return tool.run(tool.input.parse(input));
}

/** The project's facts as key, label, value and tag names. */
async function factsOf(id: string) {
  const tags = await services.tagService.listTags(id);
  return (await services.factService.listFacts(id)).map(f => [
    f.key,
    f.label,
    f.value,
    f.tagIds.map(tagId => tags.find(t => t.id === tagId)?.name),
  ]);
}

beforeEach(async () => {
  db = await openDatabase({kind: 'sqlite', path: ':memory:'});
  services = servicesFor(db);
  ({id: projectId} = await db.projects.createProject({
    name: 'tukod',
    key: 'TUK',
    path: 'W:\\work\\tukod',
    baseBranch: 'dev',
  }));
  tools = projectTools(services, projectId);
});

afterEach(async () => {
  await db.close();
});

describe("a project's tools", () => {
  it('tell whoever watches the project once a fact or a tag changed, and not when nothing did', async () => {
    const told: string[] = [];
    services.projectEvents.watch(id => told.push(id));

    await call('get_project_details', {});
    expect(told).toEqual([]);
    await call('add_tag', {name: 'api'});
    await call('set_fact', {
      key: 'people.will',
      label: 'Will',
      value: 'Product owner',
      tags: ['api'],
    });
    await call('rename_tag', {name: 'api', newName: 'http'});
    await call('remove_fact', {key: 'people.will'});
    await call('remove_tag', {name: 'http'});
    expect(told).toEqual(Array(5).fill(projectId));

    await call('remove_tag', {name: 'http'}).catch(() => {});
    expect(told).toHaveLength(5);
  });

  it('are the details tool, the fact tools and the tag tools', () => {
    expect(tools.map(t => t.name)).toEqual([
      'get_project_details',
      'set_fact',
      'remove_fact',
      'add_tag',
      'rename_tag',
      'remove_tag',
    ]);
  });

  it('set facts with tags by name, and remove them', async () => {
    await call('add_tag', {name: 'db'});
    await call('add_tag', {name: 'ui'});
    await call('set_fact', {
      key: 'folder.infra-db',
      label: 'libs/infra-db/',
      value: 'the database',
      tags: ['ui', 'db'],
    });

    expect(await factsOf(projectId)).toEqual([
      ['folder.infra-db', 'libs/infra-db/', 'the database', ['ui', 'db']],
    ]);

    await call('remove_fact', {key: 'folder.infra-db'});
    expect(await factsOf(projectId)).toEqual([]);
    await expect(
      call('remove_fact', {key: 'folder.infra-db'}),
    ).rejects.toStrictEqual(new FactNotFoundError('folder.infra-db'));
  });

  it('keep rules as facts in the rule section', async () => {
    await call('set_fact', {
      key: 'rule.no-xero',
      label: 'Never call Xero',
      value: 'It is production',
    });
    await call('set_fact', {
      key: 'rule.no-xero',
      label: 'Never call Xero',
      value: 'The account is live',
    });

    expect(await factsOf(projectId)).toEqual([
      ['rule.no-xero', 'Never call Xero', 'The account is live', []],
    ]);
  });

  it('refuse a tag the project does not have', async () => {
    await expect(
      call('set_fact', {
        key: 'summary',
        label: 'Summary',
        value: 'x',
        tags: ['ui'],
      }),
    ).rejects.toStrictEqual(new TagNotFoundError('ui'));
    expect(await factsOf(projectId)).toEqual([]);
  });

  it('add, rename and remove tags by name', async () => {
    await call('add_tag', {name: 'db'});
    await call('rename_tag', {name: 'db', newName: 'database'});
    await call('add_tag', {name: 'ui'});
    await call('remove_tag', {name: 'ui'});

    expect(
      (await services.tagService.listTags(projectId)).map(t => t.name),
    ).toEqual(['database']);
  });

  it("give the project's details as they are now, rules first", async () => {
    await call('set_fact', {key: 'summary', label: 'Summary', value: 'x'});
    await call('set_fact', {
      key: 'rule.no-xero',
      label: 'Never call Xero',
      value: 'It is production',
    });

    expect(await call('get_project_details', {})).toContain(
      [
        '## Rules',
        'Every agent working on this project must follow these.',
        '- Never call Xero: It is production (key: rule.no-xero)',
        '',
        '## Facts',
        '### summary',
        '- Summary: x (key: summary)',
      ].join('\n'),
    );
  });

  it('only ever touch their own project', async () => {
    const other = await db.projects.createProject({
      name: 'other',
      key: 'OTH',
      path: 'W:\\work\\other',
      baseBranch: 'dev',
    });

    await call('set_fact', {key: 'rule.mine', label: 'Mine', value: ''});

    expect(await services.factService.listFacts(other.id)).toEqual([]);
    expect((await factsOf(projectId)).map(([key]) => key)).toEqual([
      'rule.mine',
    ]);
  });
});

describe("a project's session options", () => {
  it("run in the project's folder, told tukod's chat instructions and its details, leaving every permission to the person", async () => {
    await call('set_fact', {
      key: 'rule.no-xero',
      label: 'Never call Xero',
      value: 'It is production',
    });

    const options = await services.projectService.sessionOptions(projectId);

    expect(options.cwd).toBe('W:\\work\\tukod');
    expect(options.systemPrompt?.mode).toBe('append');
    expect(options.systemPrompt?.text).toContain(
      'You are the chat in tukod for the project',
    );
    expect(options.systemPrompt?.text).toContain('You never change code');
    expect(options.systemPrompt?.text).toContain(
      '- Never call Xero: It is production (key: rule.no-xero)',
    );
    expect(options.tools?.map(t => t.name)).toEqual([
      ...tools.map(t => t.name),
      ...projectFilesTools(services, projectId).map(t => t.name),
      ...taskTools(services, projectId).map(t => t.name),
      ...boardTools(services, projectId).map(t => t.name),
      ...workflowTools(services).map(t => t.name),
    ]);
    // tukod answers nothing for the person: the agent's own mode decides,
    // and what it asks goes to the person.
    expect(options.canUseTool).toBeUndefined();
    expect(options.mode).toBeUndefined();
  });
});
