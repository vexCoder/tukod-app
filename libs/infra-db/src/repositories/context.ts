import type {Db, Tables} from '../adapters/sqlite/connection';

/**
 * What an adapter hands every repository. Repositories only write plain Drizzle
 * queries against `db` and `tables`, so the same code serves any SQL database.
 */
export interface RepositoryContext {
  readonly db: Db;
  readonly tables: Tables;
  /**
   * Runs `work` as one transaction: all of it is saved, or none of it. Every
   * write goes through here, so each adapter can handle its database's rules.
   */
  transaction<T>(work: (db: Db) => Promise<T>): Promise<T>;
}
