import type {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import type {SearchKind} from '../../types';

// What there is to find, in a full-text index beside the tables it comes
// from. It is only a copy: triggers keep it up with them, and it is made
// again from them whenever what goes in it, or a table, has changed.

/** A table whose rows can be found. Each piece is SQL over the row `r`. */
interface Source {
  table: string;
  /** What the rows are: one kind, or SQL that says which. */
  kind: SearchKind | {sql: (r: string) => string};
  /** What a row is called, which counts most. Empty for something said. */
  title?: (r: string) => string;
  /** The rest of its words. */
  body?: (r: string) => string;
  /** The columns its words are in. */
  words: readonly string[];
  /** Which of its rows; all of them without it. */
  only?: (r: string) => string;
  project?: (r: string) => string;
  task?: (r: string) => string;
}

/** The texts one after another, a new line between, without those not there. */
const joined = (...texts: string[]) =>
  `concat_ws(char(10), ${texts.join(', ')})`;

const ofTask = {
  task: (r: string) => `${r}.task_id`,
  project: (r: string) =>
    `(SELECT project_id FROM tasks WHERE id = ${r}.task_id)`,
};

const ofProject = {project: (r: string) => `${r}.project_id`};

const ofSession = (r: string, column: string) =>
  `(SELECT ${column} FROM sessions WHERE id = ${r}.session_id)`;

const ofWorkItem = (r: string, column: string) =>
  `(SELECT ${column} FROM tasks WHERE id =
     (SELECT task_id FROM work_items WHERE id = ${r}.work_item_id))`;

const inData = (r: string, path: string) =>
  `json_extract(${r}.data, '$.${path}')`;

/** What a prompt says, without the note the agent got after it. */
const said = (r: string) => {
  const text = inData(r, 'text');
  const note = `(char(10) || char(10) || ${inData(r, 'note')})`;
  return `CASE WHEN substr(${text}, -length(${note})) = ${note}
    THEN substr(${text}, 1, length(${text}) - length(${note}))
    ELSE ${text} END`;
};

const SOURCES: readonly Source[] = [
  {
    table: 'projects',
    kind: 'project',
    title: r => `${r}.name`,
    body: r => joined(`${r}.key`, `${r}.path`),
    words: ['name', 'key', 'path'],
    project: r => `${r}.id`,
  },
  {
    table: 'facts',
    kind: 'fact',
    title: r => `${r}.label`,
    body: r => joined(`${r}.key`, `${r}.value`),
    words: ['label', 'key', 'value'],
    ...ofProject,
  },
  {
    table: 'labels',
    kind: 'label',
    title: r => `${r}.name`,
    words: ['name'],
    ...ofProject,
  },
  {
    // Its name only: what its files say may be secret.
    table: 'project_envs',
    kind: 'env',
    title: r => `${r}.name`,
    words: ['name'],
    ...ofProject,
  },
  {
    // Its path only, for the same reason.
    table: 'project_files',
    kind: 'file',
    title: r => `${r}.path`,
    words: ['path'],
    ...ofProject,
  },
  {
    table: 'workflows',
    kind: 'workflow',
    title: r => `${r}.name`,
    words: ['name'],
  },
  {
    table: 'workflow_agents',
    kind: 'agent',
    title: r => `${r}.name`,
    body: r => `${r}.instructions`,
    words: ['name', 'instructions'],
  },
  {
    table: 'tasks',
    kind: 'task',
    title: r => `${r}.title`,
    body: r =>
      joined(
        `${r}.overview`,
        `(SELECT group_concat(concat_ws(' ', value ->> 'scope',
            value ->> 'module', value ->> 'changes', value ->> 'notes'),
            char(10)) FROM json_each(${r}.scope))`,
        `${r}.left_out`,
      ),
    words: ['title', 'overview', 'scope', 'left_out'],
    task: r => `${r}.id`,
    ...ofProject,
  },
  {
    table: 'questions',
    kind: 'question',
    title: r => `${r}.text`,
    body: r =>
      joined(
        `(SELECT group_concat(concat_ws(' ', value ->> 'label',
            value ->> 'description'), char(10)) FROM json_each(${r}.options))`,
        `${r}.custom_answer`,
      ),
    words: ['text', 'options', 'custom_answer'],
    ...ofTask,
  },
  {
    table: 'milestones',
    kind: 'milestone',
    title: r => `${r}.title`,
    body: r => `${r}.description`,
    words: ['title', 'description'],
    ...ofTask,
  },
  {
    table: 'goals',
    kind: 'goal',
    title: r => `${r}.text`,
    body: r => `${r}.description`,
    words: ['text', 'description'],
    ...ofTask,
  },
  {
    table: 'work_items',
    kind: 'work_item',
    title: r => `${r}.title`,
    body: r => joined(`${r}.description`, `${r}.outcome`, `${r}.request`),
    words: ['title', 'description', 'outcome', 'request'],
    ...ofTask,
  },
  {
    table: 'test_cases',
    kind: 'test_case',
    title: r => `${r}.text`,
    body: r => joined(`${r}.expected`, `${r}.note`),
    words: ['text', 'expected', 'note'],
    task: r => ofWorkItem(r, 'id'),
    project: r => ofWorkItem(r, 'project_id'),
  },
  {
    // What was said, by the person or an agent. What the workflow sent and
    // the answers told are found where they came from, and what an agent
    // thought or ran isn't looked in.
    table: 'session_events',
    kind: {
      sql: r =>
        `CASE WHEN ${ofSession(r, 'task_id')} IS NULL
          THEN 'chat' ELSE 'activity' END`,
    },
    body: r =>
      `CASE ${r}.type
        WHEN 'prompt' THEN ${said(r)}
        WHEN 'changes_requested' THEN ${joined(
          `(SELECT group_concat(value ->> 'text', char(10))
              FROM json_each(${r}.data, '$.items'))`,
          inData(r, 'text'),
        )}
        ELSE ${inData(r, 'text')} END`,
    words: ['data'],
    only: r =>
      `${r}.type IN ('comment', 'message', 'changes_requested')
        OR (${r}.type = 'prompt' AND ${inData(r, 'answers')} IS NULL
          AND coalesce(${inData(r, 'source.from')}, '') <> 'Workflow')`,
    task: r => ofSession(r, 'task_id'),
    project: r => ofSession(r, 'project_id'),
  },
];

const TABLES = `
  CREATE TABLE search_docs (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL,
    record_id TEXT NOT NULL UNIQUE,
    project_id TEXT,
    task_id TEXT
  );
  CREATE VIRTUAL TABLE search_text USING fts5(
    title, body, tokenize = 'unicode61 remove_diacritics 2', prefix = '1 2 3'
  );
  CREATE TABLE search_made (of TEXT NOT NULL);
`;

const docOf = (r: string) =>
  `(SELECT id FROM search_docs WHERE record_id = ${r}.id)`;

function docColumns({kind, project, task}: Source, r: string): string {
  return [
    typeof kind === 'string' ? `'${kind}'` : kind.sql(r),
    `${r}.id`,
    project?.(r) ?? 'NULL',
    task?.(r) ?? 'NULL',
  ].join(', ');
}

const wordsOf = ({title, body}: Source, r: string) => ({
  title: title?.(r) ?? `''`,
  body: body?.(r) ?? `''`,
});

/** The name of a source's trigger for one kind of change. */
const triggerOf = ({table}: Source, on: string) => `search_${table}_${on}`;

function triggers(source: Source): string {
  const {table, words, only} = source;
  const {title, body} = wordsOf(source, 'NEW');
  const when = only ? `WHEN ${only('NEW')}` : '';
  return `
    CREATE TRIGGER ${triggerOf(source, 'added')} AFTER INSERT ON ${table}
    ${when} BEGIN
      INSERT INTO search_docs (kind, record_id, project_id, task_id)
        VALUES (${docColumns(source, 'NEW')});
      INSERT INTO search_text (rowid, title, body)
        VALUES (${docOf('NEW')}, ${title}, ${body});
    END;
    CREATE TRIGGER ${triggerOf(source, 'changed')}
    AFTER UPDATE OF ${words.join(', ')} ON ${table} ${when} BEGIN
      UPDATE search_text SET title = ${title}, body = ${body}
        WHERE rowid = ${docOf('NEW')};
    END;
    CREATE TRIGGER ${triggerOf(source, 'gone')} AFTER DELETE ON ${table} BEGIN
      DELETE FROM search_text WHERE rowid = ${docOf('OLD')};
      DELETE FROM search_docs WHERE record_id = OLD.id;
    END;`;
}

function fill(source: Source): string {
  const {table, only} = source;
  const {title, body} = wordsOf(source, 'r');
  return `
    INSERT INTO search_docs (kind, record_id, project_id, task_id)
      SELECT ${docColumns(source, 'r')} FROM ${table} r
      ${only ? `WHERE ${only('r')}` : ''};
    INSERT INTO search_text (rowid, title, body)
      SELECT d.id, ${title}, ${body}
      FROM ${table} r JOIN search_docs d ON d.record_id = r.id;`;
}

/** Stops keeping the index up, so a table can be changed or made again. */
export function letGoOfSearch(client: DatabaseSync): void {
  for (const source of SOURCES) {
    for (const on of ['added', 'changed', 'gone']) {
      client.exec(`DROP TRIGGER IF EXISTS ${triggerOf(source, on)}`);
    }
  }
}

/** Keeps the index up with the tables from now on, made again if it is out of date. */
export function keepSearch(client: DatabaseSync): void {
  const tables = client
    .prepare(
      `SELECT name, sql FROM sqlite_schema
        WHERE type = 'table' AND name NOT LIKE 'search\\_%' ESCAPE '\\'
        ORDER BY name`,
    )
    .all() as Array<{name: string; sql: string}>;
  const sources = SOURCES.filter(({table}) =>
    tables.some(({name}) => name === table),
  );
  const filling = sources.map(fill);
  const made = createHash('sha256')
    .update(JSON.stringify([TABLES, filling, tables]))
    .digest('hex');
  client.exec('BEGIN IMMEDIATE');
  try {
    if (madeOf(client) !== made) {
      client.exec(`
        DROP TABLE IF EXISTS search_docs;
        DROP TABLE IF EXISTS search_text;
        DROP TABLE IF EXISTS search_made;
        ${TABLES}`);
      for (const sql of filling) client.exec(sql);
      client.prepare('INSERT INTO search_made (of) VALUES (?)').run(made);
    }
    for (const source of sources) client.exec(triggers(source));
    client.exec('COMMIT');
  } catch (error) {
    client.exec('ROLLBACK');
    throw error;
  }
}

/** What the index was made from, or `undefined` if there is none. */
function madeOf(client: DatabaseSync): string | undefined {
  const known = client
    .prepare(`SELECT 1 FROM sqlite_schema WHERE name = 'search_made'`)
    .get();
  if (!known) return undefined;
  const row = client.prepare('SELECT of FROM search_made').get();
  return row?.['of'] as string | undefined;
}
