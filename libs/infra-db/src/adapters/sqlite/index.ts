import {DatabaseAdapter} from '../../adapter';
import {sqliteMigrations} from '../../paths';
import type {RepositoryContext} from '../../repositories/context';
import {DrizzleAppSettingsRepository} from '../../repositories/app-settings';
import {DrizzleCodingAgentRepository} from '../../repositories/coding-agents';
import {DrizzleColumnRepository} from '../../repositories/columns';
import {DrizzleCounterRepository} from '../../repositories/counters';
import {DrizzleEnvRepository} from '../../repositories/envs';
import {DrizzleFileVersionRepository} from '../../repositories/file-versions';
import {DrizzleProjectFileRepository} from '../../repositories/project-files';
import {DrizzleFactRepository} from '../../repositories/facts';
import {DrizzleGoalRepository} from '../../repositories/goals';
import {DrizzleCodeCommentRepository} from '../../repositories/code-comments';
import {DrizzleMilestoneRepository} from '../../repositories/milestones';
import {DrizzleProjectRepository} from '../../repositories/projects';
import {DrizzleQuestionRepository} from '../../repositories/questions';
import {DrizzleSessionEventRepository} from '../../repositories/session-events';
import {DrizzleSessionRepository} from '../../repositories/sessions';
import {DrizzleLabelRepository} from '../../repositories/labels';
import {DrizzleTaskRepository} from '../../repositories/tasks';
import {DrizzleTestCaseRepository} from '../../repositories/test-cases';
import {DrizzleWireRepository} from '../../repositories/wires';
import {DrizzleWorkItemRepository} from '../../repositories/work-items';
import {DrizzleWorkflowAgentRepository} from '../../repositories/workflow-agents';
import {DrizzleWorkflowNodeRepository} from '../../repositories/workflow-nodes';
import {DrizzleWorkflowRepository} from '../../repositories/workflows';
import type {Database} from '../../types';
import {openConnection, tables} from './connection';
import {SqliteSearchRepository} from './search';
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
      counters: new DrizzleCounterRepository(ctx),
      facts: new DrizzleFactRepository(ctx),
      labels: new DrizzleLabelRepository(ctx),
      envs: new DrizzleEnvRepository(ctx),
      projectFiles: new DrizzleProjectFileRepository(ctx),
      fileVersions: new DrizzleFileVersionRepository(ctx),
      workflows: new DrizzleWorkflowRepository(ctx),
      columns: new DrizzleColumnRepository(ctx),
      workflowAgents: new DrizzleWorkflowAgentRepository(ctx),
      workflowNodes: new DrizzleWorkflowNodeRepository(ctx),
      wires: new DrizzleWireRepository(ctx),
      tasks: new DrizzleTaskRepository(ctx),
      questions: new DrizzleQuestionRepository(ctx),
      milestones: new DrizzleMilestoneRepository(ctx),
      codeComments: new DrizzleCodeCommentRepository(ctx),
      goals: new DrizzleGoalRepository(ctx),
      workItems: new DrizzleWorkItemRepository(ctx),
      testCases: new DrizzleTestCaseRepository(ctx),
      sessions: new DrizzleSessionRepository(ctx),
      codingAgents: new DrizzleCodingAgentRepository(ctx),
      appSettings: new DrizzleAppSettingsRepository(ctx),
      sessionEvents: new DrizzleSessionEventRepository(ctx),
      search: new SqliteSearchRepository(client),
      close: async () => close(),
    };
  }
}
