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
  ColumnRecord,
  ColumnRepository,
  Database,
  DatabaseConfig,
  FactRecord,
  FactRepository,
  GoalChanges,
  GoalRecord,
  GoalRepository,
  MilestoneChanges,
  MilestoneRecord,
  MilestoneRepository,
  NewFact,
  NewGoal,
  NewMilestone,
  NewProject,
  NewQuestion,
  NewSession,
  NewSessionEvent,
  NewTag,
  NewTask,
  NewWorkItem,
  ProjectChanges,
  ProjectRecord,
  ProjectRepository,
  QuestionChanges,
  QuestionOption,
  QuestionRecord,
  QuestionRepository,
  SessionChanges,
  SessionEventRecord,
  SessionEventRepository,
  SessionRecord,
  SessionRepository,
  TagChanges,
  TagRecord,
  TagRepository,
  TaskChanges,
  TaskRecord,
  TaskRepository,
  Timestamps,
  WorkItemChanges,
  WorkItemRecord,
  WorkItemRepository,
} from './types';
