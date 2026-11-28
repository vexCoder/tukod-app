import type {DatabaseSync} from 'node:sqlite';
import type {Db} from './connection';

/**
 * Transactions for SQLite. `node:sqlite` is synchronous, so Drizzle's own
 * transactions only take synchronous code. This one takes async code instead,
 * like every other database's, by opening the transaction itself.
 *
 * SQLite allows one writer at a time, and every write goes through here, so
 * transactions simply wait their turn. That also keeps another write from
 * landing inside an open transaction while it awaits.
 */
export function sqliteTransactions(client: DatabaseSync, db: Db) {
  let last: Promise<unknown> = Promise.resolve();

  return function transaction<T>(work: (db: Db) => Promise<T>): Promise<T> {
    const run = async () => {
      client.exec('BEGIN IMMEDIATE');
      try {
        const result = await work(db);
        client.exec('COMMIT');
        return result;
      } catch (error) {
        client.exec('ROLLBACK');
        throw error;
      }
    };
    const next = last.then(run, run);
    last = next.catch(() => {});
    return next;
  };
}
