// The SQLite tables, as Drizzle `sqliteTable(...)` definitions. Private to this
// adapter. After changing this file, see CLAUDE.md's Database section.
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

const time = (name: string) => integer(name, {mode: 'timestamp_ms'});

/** A repo tukod works on. */
export const projects = sqliteTable(
  'projects',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    /** The repo's top folder. */
    path: text('path').notNull(),
    baseBranch: text('base_branch').notNull(),
    createdAt: time('created_at').notNull(),
  },
  t => [uniqueIndex('projects_path').on(t.path)],
);

/** A project's tags, for facts and later work items to be about. */
export const tags = sqliteTable(
  'tags',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, {onDelete: 'cascade'}),
    name: text('name').notNull(),
  },
  t => [uniqueIndex('tags_project_name').on(t.projectId, t.name)],
);

/** A project's facts, numbered 1, 2, 3, … per project by `position`. */
export const facts = sqliteTable(
  'facts',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, {onDelete: 'cascade'}),
    key: text('key').notNull(),
    label: text('label').notNull(),
    value: text('value').notNull(),
    position: integer('position').notNull(),
  },
  t => [
    uniqueIndex('facts_project_key').on(t.projectId, t.key),
    index('facts_project_position').on(t.projectId, t.position),
  ],
);

/** Which tags each fact is about, in the order they were given. */
export const factTags = sqliteTable(
  'fact_tags',
  {
    factId: text('fact_id')
      .notNull()
      .references(() => facts.id, {onDelete: 'cascade'}),
    tagId: text('tag_id')
      .notNull()
      .references(() => tags.id, {onDelete: 'cascade'}),
    position: integer('position').notNull(),
  },
  t => [primaryKey({columns: [t.factId, t.tagId]})],
);

/** A conversation with an agent. The agent's own id lets it be resumed. */
export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, {onDelete: 'cascade'}),
    agent: text('agent').notNull(),
    agentSessionId: text('agent_session_id'),
    createdAt: time('created_at').notNull(),
  },
  t => [index('sessions_project').on(t.projectId, t.createdAt)],
);

/** A session's log, numbered 1, 2, 3, … per session by `seq`. */
export const sessionEvents = sqliteTable(
  'session_events',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, {onDelete: 'cascade'}),
    seq: integer('seq').notNull(),
    at: time('at').notNull(),
    type: text('type').notNull(),
    data: text('data', {mode: 'json'}).notNull(),
  },
  t => [uniqueIndex('session_events_seq').on(t.sessionId, t.seq)],
);
