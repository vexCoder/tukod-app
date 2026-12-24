import type {DatabaseSync} from 'node:sqlite';
import type {
  ColumnColor,
  SearchHit,
  SearchKind,
  SearchRepository,
} from '../../types';

/** How many words of its text a hit shows around what was found. */
const AROUND = 12;

/** Marks what was found in a text, to tell whether anything was. */
const MARK = '\u0002';

/**
 * The words as the index is asked for them: every one of them, each as the
 * start of a word. `null` if there is nothing in them to look for.
 */
function asked(words: string): string | null {
  const wanted = words
    .split(/\s+/)
    .filter(word => /[\p{L}\p{N}]/u.test(word))
    .map(word => `"${word.replaceAll('"', '""')}"*`);
  return wanted.length === 0 ? null : wanted.join(' ');
}

/** The task the words name, like `TUK-14`, `#14` or `14`, as far as it is typed. */
function numbered(words: string): {key: string | null; number: string} | null {
  const [, key, number] =
    /^(?:([a-z][a-z0-9]*)-|#)?(\d+)$/i.exec(words.trim()) ?? [];
  return number === undefined
    ? null
    : {key: key?.toUpperCase() ?? null, number};
}

/** What is found by its words: at most so many of each kind, by their place. */
const FOUND = `
  WITH worded AS MATERIALIZED (
    SELECT rowid AS id, bm25(search_text, 10, 1) AS score,
      instr(highlight(search_text, 0, '${MARK}', ''), '${MARK}') > 0 AS named
    FROM search_text WHERE search_text MATCH $words
  ),
  numbered AS (
    SELECT d.id, t.number - 1e9 AS score, 1 AS named
    FROM tasks t
    JOIN projects pr ON pr.id = t.project_id
    JOIN search_docs d ON d.record_id = t.id
    WHERE t.number LIKE $number || '%' AND pr.key = coalesce($key, pr.key)
  ),
  found AS (
    SELECT id, min(score) AS score, max(named) AS named
    FROM (SELECT * FROM worded UNION ALL SELECT * FROM numbered) GROUP BY id
  ),
  placed AS (
    SELECT * FROM (
      SELECT d.*, found.named,
        row_number() OVER (
          PARTITION BY d.kind
          ORDER BY found.named DESC, d.project_id IS $here DESC, found.score,
            d.id DESC
        ) AS place
      FROM found JOIN search_docs d ON d.id = found.id
    ) WHERE place <= $each
  )`;

/** The questions that wait for an answer, the newest first. */
const WAITING = `
  WITH placed AS (
    SELECT d.*, 1 AS named,
      row_number() OVER (
        ORDER BY d.project_id IS $here DESC, q.created_at DESC, d.id DESC
      ) AS place
    FROM questions q
    JOIN search_docs d ON d.record_id = q.id
    JOIN tasks t ON t.id = q.task_id
    WHERE q.answered_at IS NULL AND q.skipped_at IS NULL
      AND t.cancelled_at IS NULL AND t.archived_at IS NULL
    ORDER BY place LIMIT $limit
  )`;

/** What has the ids given, in their order. */
const LISTED = `
  WITH placed AS (
    SELECT d.*, 1 AS named, ids.key AS place
    FROM json_each($ids) ids JOIN search_docs d ON d.record_id = ids.value
  )`;

/** What a hit is, for each of those placed before it. */
const HITS = `
  SELECT p.id AS doc, p.kind, p.record_id AS id, p.named,
    s.title,
    p.project_id AS projectId, pr.key AS projectKey, pr.name AS projectName,
    p.task_id AS taskId, t.number AS taskNumber, t.title AS taskTitle,
    c.name AS columnName, c.color AS columnColor,
    coalesce(q.number, w.number, tc.number, g.number, m.number) AS number,
    of.number AS workItemNumber,
    CASE p.kind
      WHEN 'question' THEN CASE
        WHEN q.skipped_at IS NOT NULL THEN 'skipped'
        WHEN q.answered_at IS NOT NULL THEN 'answered'
        ELSE 'open' END
      WHEN 'work_item' THEN w.status
      WHEN 'test_case' THEN tc.status
    END AS status,
    wf.id AS workflowId, wf.name AS workflowName,
    e.session_id AS sessionId,
    CASE WHEN p.kind = 'agent' THEN wa.agent
      WHEN e.type = 'message' THEN se.agent END AS agent,
    e.created_at AS at
  FROM placed p
  JOIN search_text s ON s.rowid = p.id
  LEFT JOIN projects pr ON pr.id = p.project_id
  LEFT JOIN tasks t ON t.id = p.task_id
  LEFT JOIN workflow_columns c ON c.id = t.column_id
  LEFT JOIN questions q ON q.id = p.record_id
  LEFT JOIN milestones m ON m.id = p.record_id
  LEFT JOIN goals g ON g.id = p.record_id
  LEFT JOIN work_items w ON w.id = p.record_id
  LEFT JOIN test_cases tc ON tc.id = p.record_id
  LEFT JOIN work_items of ON of.id = tc.work_item_id
  LEFT JOIN session_events e ON e.id = p.record_id
  LEFT JOIN sessions se ON se.id = e.session_id
  LEFT JOIN workflow_agents wa ON wa.id = p.record_id
  LEFT JOIN workflows wf
    ON wf.id = CASE p.kind WHEN 'agent' THEN wa.workflow_id ELSE p.record_id END
  ORDER BY `;

const PASSAGES = `
  SELECT rowid AS doc, snippet(search_text, 1, '', '', '…', ${AROUND}) AS passage
  FROM search_text
  WHERE search_text MATCH $words AND rowid IN (SELECT value FROM json_each($docs))`;

interface Row {
  doc: number;
  kind: SearchKind;
  id: string;
  named: number;
  title: string;
  projectId: string | null;
  projectKey: string | null;
  projectName: string | null;
  taskId: string | null;
  taskNumber: number | null;
  taskTitle: string | null;
  columnName: string | null;
  columnColor: string | null;
  number: number | null;
  workItemNumber: number | null;
  status: string | null;
  workflowId: string | null;
  workflowName: string | null;
  sessionId: string | null;
  agent: string | null;
  at: number | null;
}

/** Searches the full-text index `search-index.ts` keeps. */
export class SqliteSearchRepository implements SearchRepository {
  constructor(private readonly client: DatabaseSync) {}

  async search(
    words: string,
    {projectId, each}: {projectId: string | null; each: number},
  ): Promise<SearchHit[]> {
    const match = asked(words);
    if (match === null) return [];
    const task = numbered(words);
    const rows = this.client.prepare(`${FOUND}${HITS} p.kind, p.place`).all({
      $words: match,
      $number: task?.number ?? null,
      $key: task?.key ?? null,
      $here: projectId,
      $each: each,
    }) as unknown as Row[];
    const passages = new Map(
      this.client
        .prepare(PASSAGES)
        .all({
          $words: match,
          $docs: JSON.stringify(rows.filter(r => !r.named).map(r => r.doc)),
        })
        .map(row => [row['doc'], row['passage'] as string]),
    );
    return rows.map(row => hitOf(row, passages.get(row.doc)));
  }

  async listWaiting({
    projectId,
    limit,
  }: {
    projectId: string | null;
    limit: number;
  }): Promise<SearchHit[]> {
    const rows = this.client
      .prepare(`${WAITING}${HITS} p.place`)
      .all({$here: projectId, $limit: limit}) as unknown as Row[];
    return rows.map(row => hitOf(row));
  }

  async listHits(ids: readonly string[]): Promise<SearchHit[]> {
    const rows = this.client
      .prepare(`${LISTED}${HITS} p.place`)
      .all({$ids: JSON.stringify(ids)}) as unknown as Row[];
    return rows.map(row => hitOf(row));
  }
}

function hitOf(row: Row, passage: string | null = null): SearchHit {
  return {
    kind: row.kind,
    id: row.id,
    title: row.title,
    passage,
    project:
      row.projectId === null
        ? null
        : {
            id: row.projectId,
            key: row.projectKey!,
            name: row.projectName!,
          },
    task:
      row.taskId === null
        ? null
        : {
            id: row.taskId,
            number: row.taskNumber!,
            title: row.taskTitle!,
            column:
              row.columnName === null
                ? null
                : {
                    name: row.columnName,
                    color: row.columnColor as ColumnColor,
                  },
          },
    number: row.number,
    workItemNumber: row.workItemNumber,
    status: row.status as SearchHit['status'],
    workflow:
      row.workflowId === null
        ? null
        : {id: row.workflowId, name: row.workflowName!},
    sessionId: row.sessionId,
    agent: row.agent,
    at: row.at === null ? null : new Date(row.at),
  };
}
