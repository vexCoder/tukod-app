import {openDatabase, type Database} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it} from 'vite-plus/test';
import {
  FactService,
  RuleService,
  TagNameTakenError,
  TagNotFoundError,
  TagService,
} from '../src/index';

let db: Database;
let facts: FactService;
let rules: RuleService;
let tags: TagService;
let projectId: string;

beforeEach(async () => {
  db = await openDatabase({kind: 'sqlite', path: ':memory:'});
  const deps = {
    projectRepository: db.projects,
    ruleRepository: db.rules,
    tagRepository: db.tags,
  };
  facts = new FactService(deps);
  rules = new RuleService(deps);
  tags = new TagService(deps);
  ({id: projectId} = await db.projects.createProject({
    name: 'tukod',
    path: '/work/tukod',
    baseBranch: 'dev',
    createdAt: new Date(0),
  }));
});

afterEach(async () => {
  await db.close();
});

const factsOf = async (id: string) => (await db.projects.getProject(id))?.facts;

describe('facts', () => {
  it('sets, replaces and removes facts, keeping their order', async () => {
    await facts.setFact(projectId, {
      key: 'summary',
      label: 'Summary',
      value: 'Wraps agents',
    });
    await facts.setFact(projectId, {
      key: 'command.test',
      label: 'test',
      value: 'npm test',
    });
    await facts.setFact(projectId, {
      key: 'summary',
      label: 'Summary',
      value: 'Wraps coding agents',
    });

    expect(await factsOf(projectId)).toEqual([
      {
        key: 'summary',
        label: 'Summary',
        value: 'Wraps coding agents',
        tagIds: [],
      },
      {key: 'command.test', label: 'test', value: 'npm test', tagIds: []},
    ]);

    await facts.removeFact(projectId, 'summary');
    expect((await factsOf(projectId))?.map(f => f.key)).toEqual([
      'command.test',
    ]);
  });

  it("only takes tags of the fact's own project", async () => {
    const other = await db.projects.createProject({
      name: 'other',
      path: '/work/other',
      baseBranch: 'dev',
      createdAt: new Date(0),
    });
    const theirs = await tags.addTag(other.id, 'db');

    await expect(
      facts.setFact(projectId, {
        key: 'folder.db',
        label: 'db/',
        value: 'x',
        tagIds: [theirs.id],
      }),
    ).rejects.toStrictEqual(new TagNotFoundError(theirs.id));
    expect(await factsOf(projectId)).toEqual([]);
  });
});

describe('rules', () => {
  it('adds rules in order, updates and removes them', async () => {
    const xero = await rules.addRule(projectId, {
      text: 'Never call Xero',
      why: 'It is production',
    });
    const git = await rules.addRule(projectId, {
      text: 'Keep tests out of git',
      why: '',
    });
    await rules.updateRule(git.id, {why: 'The repo is not ours'});

    expect(await rules.listRules(projectId)).toEqual([
      xero,
      {...git, why: 'The repo is not ours'},
    ]);

    await rules.removeRule(xero.id);
    expect((await rules.listRules(projectId)).map(r => r.text)).toEqual([
      'Keep tests out of git',
    ]);
  });
});

describe('tags', () => {
  it('adds and renames tags, and refuses a name already taken', async () => {
    const dbTag = await tags.addTag(projectId, 'db');
    await tags.addTag(projectId, 'ui');

    await expect(tags.addTag(projectId, 'db')).rejects.toStrictEqual(
      new TagNameTakenError('db'),
    );
    await expect(tags.renameTag(dbTag.id, 'ui')).rejects.toStrictEqual(
      new TagNameTakenError('ui'),
    );
    await tags.renameTag(dbTag.id, 'database');

    expect((await tags.listTags(projectId)).map(t => t.name)).toEqual([
      'database',
      'ui',
    ]);
  });

  it('keeps a renamed tag on its facts, and takes a removed one off', async () => {
    const dbTag = await tags.addTag(projectId, 'db');
    await facts.setFact(projectId, {
      key: 'folder.infra-db',
      label: 'libs/infra-db/',
      value: 'the database',
      tagIds: [dbTag.id],
    });

    await tags.renameTag(dbTag.id, 'database');
    expect((await factsOf(projectId))?.[0]?.tagIds).toEqual([dbTag.id]);

    await tags.removeTag(dbTag.id);
    expect((await factsOf(projectId))?.[0]?.tagIds).toEqual([]);
  });
});
