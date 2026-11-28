import {DatabaseAdapter} from '../../adapter';
import {sqliteMigrations} from '../../paths';
import type {RepositoryContext} from '../../repositories/context';
import {DrizzleColumnRepository} from '../../repositories/columns';
import {DrizzleFactRepository} from '../../repositories/facts';
import {DrizzleGoalRepository} from '../../repositories/goals';
import {DrizzleMilestoneRepository} from '../../repositories/milestones';
import {DrizzleProjectRepository} from '../../repositories/projects';
import {DrizzleQuestionRepository} from '../../repositories/questions';
import {DrizzleSessionEventRepository} from '../../repositories/session-events';
import {DrizzleSessionRepository} from '../../repositories/sessions';
import {DrizzleTagRepository} from '../../repositories/tags';
import {DrizzleTaskRepository} from '../../repositories/tasks';
import {DrizzleWorkItemRepository} from '../../repositories/work-items';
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
      columns: new DrizzleColumnRepository(ctx),
      tasks: new DrizzleTaskRepository(ctx),
      questions: new DrizzleQuestionRepository(ctx),
      milestones: new DrizzleMilestoneRepository(ctx),
      goals: new DrizzleGoalRepository(ctx),
      workItems: new DrizzleWorkItemRepository(ctx),
      sessions: new DrizzleSessionRepository(ctx),
      sessionEvents: new DrizzleSessionEventRepository(ctx),
      close: async () => close(),
    };
  }
}
