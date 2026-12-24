import {openDatabase, type Database} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it} from 'vite-plus/test';
import {
  FactNotFoundError,
  FactService,
  LabelNameTakenError,
  LabelNotFoundError,
  LabelService,
} from '../src/index';

let db: Database;
let facts: FactService;
let labels: LabelService;
let projectId: string;

beforeEach(async () => {
  db = await openDatabase({kind: 'sqlite', path: ':memory:'});
  const deps = {
    projectRepository: db.projects,
    factRepository: db.facts,
    labelRepository: db.labels,
  };
  facts = new FactService(deps);
  labels = new LabelService(deps);
  ({id: projectId} = await db.projects.createProject({
    name: 'tukod',
    key: 'TUK',
    path: '/work/tukod',
    baseBranch: 'dev',
  }));
});

afterEach(async () => {
  await db.close();
});

/** What's saved, without the ids. */
const saved = async (id: string) =>
  (await facts.listFacts(id)).map(
    ({key, label, value, labelIds, position}) => ({
      key,
      label,
      value,
      labelIds,
      position,
    }),
  );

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
        labelIds: [],
        position: 1,
      },
      {
        key: 'command.test',
        label: 'test',
        value: 'npm test',
        labelIds: [],
        position: 2,
      },
    ]);

    await facts.removeFact(projectId, 'summary');
    expect((await saved(projectId)).map(f => f.key)).toEqual(['command.test']);
    await expect(facts.removeFact(projectId, 'summary')).rejects.toStrictEqual(
      new FactNotFoundError('summary'),
    );
  });

  it('keeps rules as facts in the rule section, with why and labels', async () => {
    const dbLabel = await labels.addLabel(projectId, 'db');

    await facts.setFact(projectId, {
      key: 'rule.no-xero',
      label: 'Never call Xero',
      value: 'It is production',
      labelIds: [dbLabel.id],
    });

    expect(await saved(projectId)).toEqual([
      {
        key: 'rule.no-xero',
        label: 'Never call Xero',
        value: 'It is production',
        labelIds: [dbLabel.id],
        position: 1,
      },
    ]);
  });

  it("only takes labels of the fact's own project", async () => {
    const other = await db.projects.createProject({
      name: 'other',
      key: 'OTH',
      path: '/work/other',
      baseBranch: 'dev',
    });
    const theirs = await labels.addLabel(other.id, 'db');

    await expect(
      facts.setFact(projectId, {
        key: 'folder.db',
        label: 'db/',
        value: 'x',
        labelIds: [theirs.id],
      }),
    ).rejects.toStrictEqual(new LabelNotFoundError(theirs.id));
    expect(await saved(projectId)).toEqual([]);
  });

  it("keeps each project's facts apart, even with the same key", async () => {
    const other = await db.projects.createProject({
      name: 'other',
      key: 'OTH',
      path: '/work/other',
      baseBranch: 'dev',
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

describe('labels', () => {
  it('adds and renames labels, and refuses a name already taken', async () => {
    const dbLabel = await labels.addLabel(projectId, 'db');
    await labels.addLabel(projectId, 'ui');

    await expect(labels.addLabel(projectId, 'db')).rejects.toStrictEqual(
      new LabelNameTakenError('db'),
    );
    await expect(labels.renameLabel(dbLabel.id, 'ui')).rejects.toStrictEqual(
      new LabelNameTakenError('ui'),
    );
    await labels.renameLabel(dbLabel.id, 'database');

    expect((await labels.listLabels(projectId)).map(t => t.name)).toEqual([
      'database',
      'ui',
    ]);
  });

  it('keeps a renamed label on its facts, and takes a removed one off', async () => {
    const dbLabel = await labels.addLabel(projectId, 'db');
    const uiLabel = await labels.addLabel(projectId, 'ui');
    await facts.setFact(projectId, {
      key: 'folder.infra-db',
      label: 'libs/infra-db/',
      value: 'the database',
      labelIds: [dbLabel.id, uiLabel.id],
    });

    await labels.renameLabel(dbLabel.id, 'database');
    expect((await saved(projectId))[0]?.labelIds).toEqual([
      dbLabel.id,
      uiLabel.id,
    ]);

    await labels.removeLabel(dbLabel.id);
    expect((await saved(projectId))[0]?.labelIds).toEqual([uiLabel.id]);
  });
});
