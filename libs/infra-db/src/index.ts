import type {DatabaseAdapter} from './adapter';
import {SqliteAdapter} from './adapters/sqlite';
import type {Database, DatabaseConfig} from './types';

// Every database tukod can use. Only this file names them.
const adapters: {[K in DatabaseConfig['kind']]: DatabaseAdapter<K>} = {
  sqlite: new SqliteAdapter(),
};

/** Opens the database (created if missing) and brings it up to date. */
export function openDatabase(config: DatabaseConfig): Promise<Database> {
  return adapters[config.kind].open(config);
}

export type {
  Database,
  DatabaseConfig,
  EventRecord,
  EventStore,
  FileChangeRecord,
  NewEvent,
  NewSession,
  SessionRecord,
  SessionStore,
  ToolCallRecord,
  ToolCallState,
  ToolCallStore,
  TurnRecord,
  TurnStore,
  Usage,
} from './types';
