import {openDatabase, type Database} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it} from 'vite-plus/test';
import {
  FactNotFoundError,
  FactService,
  TagNameTakenError,
  TagNotFoundError,
  TagService,
} from '../src/index';

let db: Database;
let facts: FactService;
let tags: TagService;
let projectId: string;

beforeEach(async () => {
  db = await openDatabase({kind: 'sqlite', path: ':memory:'});
  const deps = {
    projectRepository: db.projects,
    factRepository: db.facts,
    tagRepository: db.tags,
  };
  facts = new FactService(deps);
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

/** What's saved, without the ids. */
const saved = async (id: string) =>
  (await facts.listFacts(id)).map(({key, label, value, tagIds, position}) => ({
    key,
    label,
    value,
    tagIds,
    position,
  }));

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

    expect(await saved(projectId)).toEqual([
      {
        key: 'summary',
        label: 'Summary',
        value: 'Wraps coding agents',
        tagIds: [],
        position: 1,
      },
      {
        key: 'command.test',
        label: 'test',
        value: 'npm test',
        tagIds: [],
        position: 2,
      },
    ]);

    await facts.removeFact(projectId, 'summary');
    expect((await saved(projectId)).map(f => f.key)).toEqual(['command.test']);
    await expect(facts.removeFact(projectId, 'summary')).rejects.toStrictEqual(
      new FactNotFoundError('summary'),
    );
  });

  it('keeps rules as facts in the rule section, with why and tags', async () => {
    const dbTag = await tags.addTag(projectId, 'db');

    await facts.setFact(projectId, {
      key: 'rule.no-xero',
      label: 'Never call Xero',
      value: 'It is production',
      tagIds: [dbTag.id],
    });

    expect(await saved(projectId)).toEqual([
      {
        key: 'rule.no-xero',
        label: 'Never call Xero',
        value: 'It is production',
        tagIds: [dbTag.id],
        position: 1,
      },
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
    expect(await saved(projectId)).toEqual([]);
  });

  it("keeps each project's facts apart, even with the same key", async () => {
    const other = await db.projects.createProject({
      name: 'other',
      path: '/work/other',
      baseBranch: 'dev',
      createdAt: new Date(0),
    });

    await facts.setFact(projectId, {key: 'summary', label: 'S', value: 'mine'});
    await facts.setFact(other.id, {
      key: 'summary',
      label: 'S',
      value: 'theirs',
    });
    await facts.removeFact(other.id, 'summary');

    expect((await saved(projectId)).map(f => f.value)).toEqual(['mine']);
    expect(await saved(other.id)).toEqual([]);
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
    const uiTag = await tags.addTag(projectId, 'ui');
    await facts.setFact(projectId, {
      key: 'folder.infra-db',
      label: 'libs/infra-db/',
      value: 'the database',
      tagIds: [dbTag.id, uiTag.id],
    });

    await tags.renameTag(dbTag.id, 'database');
    expect((await saved(projectId))[0]?.tagIds).toEqual([dbTag.id, uiTag.id]);

    await tags.removeTag(dbTag.id);
    expect((await saved(projectId))[0]?.tagIds).toEqual([uiTag.id]);
  });
});
