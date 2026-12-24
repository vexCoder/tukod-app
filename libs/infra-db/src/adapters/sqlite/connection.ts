import {existsSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {drizzle, type NodeSQLiteDatabase} from 'drizzle-orm/node-sqlite';
import {migrate} from 'drizzle-orm/node-sqlite/migrator';
import * as schema from './schema';
import {keepSearch, letGoOfSearch} from './search-index';

/** The Drizzle database and tables the repositories are handed. */
export type Db = NodeSQLiteDatabase;
export type Tables = typeof schema;
export const tables: Tables = schema;

/** An open SQLite database. Private to this adapter. */
export interface Connection {
  readonly db: Db;
  /** The raw SQLite handle, for the few things Drizzle doesn't cover. */
  readonly client: DatabaseSync;
  readonly close: () => void;
}

/**
 * Opens (or creates) the database and brings its schema up to date by applying
 * any migrations it hasn't had yet, and the search index with it. Pass `:memory:` for a throwaway database.
 */
export function openConnection(options: {
  path: string;
  migrationsFolder: string;
}): Connection {
  const client = new DatabaseSync(options.path);
  client.exec('PRAGMA foreign_keys = ON');
  // Wait for a lock instead of failing at once when another connection writes.
  client.exec('PRAGMA busy_timeout = 5000');
  // Write-ahead logging: readers don't block the writer. Files only.
  if (options.path !== ':memory:') client.exec('PRAGMA journal_mode = WAL');

  const db = drizzle({client});
  letGoOfSearch(client);
  if (existsSync(options.migrationsFolder)) {
    migrate(db, {migrationsFolder: options.migrationsFolder});
  }

  keepSearch(client);

  return {db, client, close: () => client.close()};
}
