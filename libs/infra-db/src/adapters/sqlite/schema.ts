// The SQLite tables, as Drizzle `sqliteTable(...)` definitions. Private to this
// adapter. After changing this file, see CLAUDE.md's Database section.
import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import type {Fact} from '../../types';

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
    /** Nothing looks inside them, so they're kept as one list. */
    facts: text('facts', {mode: 'json'}).$type<Fact[]>().notNull(),
    createdAt: time('created_at').notNull(),
  },
  t => [uniqueIndex('projects_path').on(t.path)],
);

/** A project's rules, numbered 1, 2, 3, … per project by `position`. */
export const rules = sqliteTable(
  'rules',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, {onDelete: 'cascade'}),
    text: text('text').notNull(),
    why: text('why').notNull(),
    position: integer('position').notNull(),
  },
  t => [index('rules_project_position').on(t.projectId, t.position)],
);

/** A project's tags. Facts point at them by id. */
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
