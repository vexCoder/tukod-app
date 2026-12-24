import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {afterEach, beforeEach, describe, expect, it} from 'vite-plus/test';
import {openDatabase} from '../../../src/index';

let dir: string;
let path: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tukod-db-'));
  path = join(dir, 'tukod.db');
});
afterEach(() => rmSync(dir, {recursive: true, force: true}));

/** The names of the projects found by the words, in the database opened anew. */
async function foundAnew(words: string): Promise<string[]> {
  const db = await openDatabase({kind: 'sqlite', path});
  const hits = await db.search.search(words, {projectId: null, each: 9});
  await db.close();
  return hits.map(h => h.title);
}

/** A database with one project, closed again. */
async function withProject(name: string): Promise<void> {
  const db = await openDatabase({kind: 'sqlite', path});
  await db.projects.createProject({
    name,
    key: 'APP',
    path: '/work/app',
    baseBranch: 'dev',
  });
  await db.close();
}

/** Runs the SQL on the file as it is, without tukod. */
function raw(sql: string): void {
  const client = new DatabaseSync(path);
  client.exec(sql);
  client.close();
}

const UNWATCHED = `
  DROP TRIGGER search_projects_added;
  DROP TRIGGER search_projects_changed;
  DROP TRIGGER search_projects_gone;`;

describe('the search index', () => {
  it('stays with the database file', async () => {
    await withProject('Zebra');

    expect(await foundAnew('zebra')).toEqual(['Zebra']);
    expect(await foundAnew('zebra')).toEqual(['Zebra']);
  });

  it('is made of what was saved before there was one', async () => {
    await withProject('Zebra');
    raw(`${UNWATCHED}
      DROP TABLE search_docs; DROP TABLE search_text; DROP TABLE search_made;`);

    expect(await foundAnew('zebra')).toEqual(['Zebra']);
  });

  it('is made again once a table has changed', async () => {
    await withProject('Zebra');
    raw(`${UNWATCHED}
      UPDATE projects SET name = 'Horse';
      ALTER TABLE projects ADD COLUMN mood TEXT;`);

    expect(await foundAnew('horse')).toEqual(['Horse']);
    expect(await foundAnew('zebra')).toEqual([]);
  });
});
