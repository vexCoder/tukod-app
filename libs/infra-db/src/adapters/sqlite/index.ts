import {DatabaseAdapter} from '../../adapter';
import {sqliteMigrations} from '../../paths';
import type {RepositoryContext} from '../../repositories/context';
import {DrizzleFactRepository} from '../../repositories/facts';
import {DrizzleProjectRepository} from '../../repositories/projects';
import {DrizzleSessionEventRepository} from '../../repositories/session-events';
import {DrizzleSessionRepository} from '../../repositories/sessions';
import {DrizzleTagRepository} from '../../repositories/tags';
import type {Database} from '../../types';
import {openConnection, tables} from './connection';
import {sqliteTransactions} from './transaction';

/** SQLite through Node's built-in `node:sqlite`, with Drizzle. */
export class SqliteAdapter extends DatabaseAdapter<'sqlite'> {
  readonly kind = 'sqlite';

  async open({path}: {path: string}): Promise<Database> {
    const {db, client, close} = openConnection({
      path,
      migrationsFolder: sqliteMigrations,
    });
    const ctx: RepositoryContext = {
      db,
      tables,
      transaction: sqliteTransactions(client, db),
    };
    return {
      projects: new DrizzleProjectRepository(ctx),
      facts: new DrizzleFactRepository(ctx),
      tags: new DrizzleTagRepository(ctx),
      sessions: new DrizzleSessionRepository(ctx),
      sessionEvents: new DrizzleSessionEventRepository(ctx),
      close: async () => close(),
    };
  }
}
