import type {AgentTool, ToolCall} from '@tukod/infra-agent';
import {openDatabase, type Database} from '@tukod/infra-db';
import {Git} from '@tukod/infra-git';
import {afterEach, beforeEach, describe, expect, it} from 'vite-plus/test';
import {
  FactNotFoundError,
  FactService,
  ProjectService,
  projectTools,
  TagNotFoundError,
  TagService,
} from '../src/index';

let db: Database;
let services: {
  projectService: ProjectService;
  factService: FactService;
  tagService: TagService;
};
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
  const repositories = {
    projectRepository: db.projects,
    factRepository: db.facts,
    tagRepository: db.tags,
  };
  const factService = new FactService(repositories);
  const tagService = new TagService(repositories);
  services = {
    projectService: new ProjectService({
      ...repositories,
      git: new Git(),
      factService,
      tagService,
    }),
    factService,
    tagService,
  };
  ({id: projectId} = await db.projects.createProject({
    name: 'tukod',
    path: 'W:\\work\\tukod',
    baseBranch: 'dev',
    createdAt: new Date(0),
  }));
  tools = projectTools(services, projectId);
});

afterEach(async () => {
  await db.close();
});

describe("a project's tools", () => {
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
        '- Never call Xero Why: It is production (key: rule.no-xero)',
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
      path: 'W:\\work\\other',
      baseBranch: 'dev',
      createdAt: new Date(0),
    });

    await call('set_fact', {key: 'rule.mine', label: 'Mine', value: ''});

    expect(await services.factService.listFacts(other.id)).toEqual([]);
    expect((await factsOf(projectId)).map(([key]) => key)).toEqual([
      'rule.mine',
    ]);
  });
});

describe("a project's session options", () => {
  it("run in the project's folder, told its details, reading only", async () => {
    await call('set_fact', {
      key: 'rule.no-xero',
      label: 'Never call Xero',
      value: 'It is production',
    });

    const options = await services.projectService.sessionOptions(projectId);

    expect(options.cwd).toBe('W:\\work\\tukod');
    expect(options.systemPrompt?.mode).toBe('append');
    expect(options.systemPrompt?.text).toContain(
      '- Never call Xero Why: It is production (key: rule.no-xero)',
    );
    expect(options.systemPrompt?.text).toContain("you can't change it");
    expect(options.tools?.map(t => t.name)).toEqual(tools.map(t => t.name));
    const ask = (kind: string) =>
      options.canUseTool?.({toolCall: {kind} as unknown as ToolCall});
    for (const kind of ['read', 'search', 'think', 'fetch']) {
      expect(ask(kind)).toBe('allow');
    }
    for (const kind of [
      'edit',
      'delete',
      'move',
      'execute',
      'switch_mode',
      'other',
    ]) {
      expect(ask(kind)).toBe('reject');
    }
  });
});
