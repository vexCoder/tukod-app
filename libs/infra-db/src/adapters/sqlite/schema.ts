// The SQLite tables, as Drizzle `sqliteTable(...)` definitions. Private to this
// adapter. After changing this file, see CLAUDE.md's Database section.
import {integer, sqliteTable, text, uniqueIndex} from 'drizzle-orm/sqlite-core';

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
