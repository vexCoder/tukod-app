import {DatabaseAdapter} from '../../adapter';
import {sqliteMigrations} from '../../paths';
import type {RepositoryContext} from '../../repositories/context';
import {EventRepository} from '../../repositories/events';
import {SessionRepository} from '../../repositories/sessions';
import {ToolCallRepository} from '../../repositories/tool-calls';
import {TurnRepository} from '../../repositories/turns';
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
      sessions: new SessionRepository(ctx),
      turns: new TurnRepository(ctx),
      events: new EventRepository(ctx),
      toolCalls: new ToolCallRepository(ctx),
      close: async () => close(),
    };
  }
}
