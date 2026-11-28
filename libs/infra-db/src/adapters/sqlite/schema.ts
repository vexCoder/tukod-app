// The SQLite tables, as Drizzle `sqliteTable(...)` definitions. Private to this
// adapter. After changing this file, see CLAUDE.md's Database section.
import {
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

const time = (name: string) => integer(name, {mode: 'timestamp_ms'});

/** One session with an agent. */
export const sessions = sqliteTable(
  'sessions',
  {
    /** The agent's own session id. */
    id: text('id').primaryKey(),
    agent: text('agent').notNull(),
    cwd: text('cwd').notNull(),
    model: text('model'),
    effort: text('effort'),
    startedAt: time('started_at').notNull(),
    closedAt: time('closed_at'),
  },
  t => [index('sessions_started_at').on(t.startedAt)],
);

/** One task given to the agent, from send() until the agent stops. */
export const turns = sqliteTable(
  'turns',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, {onDelete: 'cascade'}),
    prompt: text('prompt').notNull(),
    stopReason: text('stop_reason'),
    startedAt: time('started_at').notNull(),
    endedAt: time('ended_at'),
    // The last usage report of the turn.
    contextUsed: integer('context_used'),
    contextSize: integer('context_size'),
    costAmount: real('cost_amount'),
    costCurrency: text('cost_currency'),
  },
  t => [index('turns_session_id').on(t.sessionId, t.startedAt)],
);

/** The session's log, numbered 1, 2, 3, … per session by `seq`. */
export const events = sqliteTable(
  'events',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, {onDelete: 'cascade'}),
    turnId: text('turn_id').references(() => turns.id, {onDelete: 'cascade'}),
    seq: integer('seq').notNull(),
    at: time('at').notNull(),
    type: text('type').notNull(),
    data: text('data', {mode: 'json'}).notNull(),
  },
  t => [uniqueIndex('events_session_seq').on(t.sessionId, t.seq)],
);

/** One tool call, as assembled from all its updates. */
export const toolCalls = sqliteTable(
  'tool_calls',
  {
    id: text('id').primaryKey(),
    turnId: text('turn_id')
      .notNull()
      .references(() => turns.id, {onDelete: 'cascade'}),
    callId: text('call_id').notNull(),
    name: text('name'),
    kind: text('kind').notNull(),
    title: text('title').notNull(),
    status: text('status').notNull(),
    command: text('command'),
    input: text('input', {mode: 'json'}),
    output: text('output').notNull().default(''),
    permission: text('permission'),
    startedAt: time('started_at').notNull(),
    finishedAt: time('finished_at'),
  },
  t => [
    uniqueIndex('tool_calls_turn_call').on(t.turnId, t.callId),
    index('tool_calls_turn_started').on(t.turnId, t.startedAt),
  ],
);

/** A tool call's file changes, in the order the call reported them. */
export const fileChanges = sqliteTable(
  'file_changes',
  {
    id: integer('id').primaryKey({autoIncrement: true}),
    toolCallId: text('tool_call_id')
      .notNull()
      .references(() => toolCalls.id, {onDelete: 'cascade'}),
    position: integer('position').notNull(),
    path: text('path').notNull(),
    oldText: text('old_text'),
    newText: text('new_text').notNull(),
  },
  t => [
    index('file_changes_tool_call').on(t.toolCallId, t.position),
    index('file_changes_path').on(t.path),
  ],
);
