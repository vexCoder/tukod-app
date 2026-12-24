// The SQLite tables, as Drizzle `sqliteTable(...)` definitions. Private to this
// adapter. After changing this file, see CLAUDE.md's Database section.
import {
  blob,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import type {
  AutoCompact,
  ColumnCategory,
  ColumnColor,
  CodeFont,
  CommentPlace,
  EnvFile,
  FilePick,
  HeldSend,
  NodeKind,
  NodePort,
  PickedBy,
  QuestionOption,
  ScopeRow,
  TaskCleaning,
  TaskType,
  TestStatus,
  TextSize,
  Theme,
  WorkItemStatus,
} from '../../types';

const time = (name: string) => integer(name, {mode: 'timestamp_ms'});

/** When a row was made and last changed. Every table that changes has both. */
const stamps = () => ({
  createdAt: time('created_at').notNull(),
  updatedAt: time('updated_at').notNull(),
});

/** What each coding agent does unless a chat or a named agent says otherwise. */
export const codingAgents = sqliteTable('coding_agents', {
  agent: text('agent').primaryKey(),
  mode: text('mode'),
  model: text('model'),
  effort: text('effort'),
  autoCompact: text('auto_compact', {mode: 'json'}).$type<AutoCompact>(),
  /** It was logged out of from tukod, or refused a turn for want of a login, and nothing said otherwise since. */
  signedOut: integer('signed_out', {mode: 'boolean'}).notNull().default(false),
  updatedAt: time('updated_at').notNull(),
});

/** tukod's own settings: one row, made the first time one is set. */
export const appSettings = sqliteTable('app_settings', {
  /** Always `app`. */
  id: text('id').primaryKey(),
  theme: text('theme').$type<Theme>(),
  textSize: text('text_size').$type<TextSize>(),
  codeFont: text('code_font', {mode: 'json'}).$type<CodeFont>(),
  diffFont: text('diff_font', {mode: 'json'}).$type<CodeFont>(),
  reduceMotion: integer('reduce_motion', {mode: 'boolean'}),
  worktreeRoot: text('worktree_root'),
  updatedAt: time('updated_at').notNull(),
});

/** A repo tukod works on. */
export const projects = sqliteTable(
  'projects',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    key: text('key').notNull(),
    /** The repo's top folder. */
    path: text('path').notNull(),
    /** Other folders its agents may work in, in order. */
    folders: text('folders', {mode: 'json'}).$type<string[]>().notNull(),
    baseBranch: text('base_branch').notNull(),
    /** The workflow its board runs on. It can't go while a project is on it. */
    workflowId: text('workflow_id').references(() => workflows.id, {
      onDelete: 'no action',
    }),
    ...stamps(),
  },
  t => [
    uniqueIndex('projects_path').on(t.path),
    uniqueIndex('projects_key').on(t.key),
  ],
);

/** Each project's counter: the last number it gave. */
export const counters = sqliteTable('project_counters', {
  projectId: text('project_id')
    .primaryKey()
    .references(() => projects.id, {onDelete: 'cascade'}),
  value: integer('value').notNull(),
  ...stamps(),
});

/** A project's labels, for its facts and work items to be about. */
export const labels = sqliteTable(
  'labels',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, {onDelete: 'cascade'}),
    name: text('name').notNull(),
    ...stamps(),
  },
  t => [uniqueIndex('labels_project_name').on(t.projectId, t.name)],
);

/** A project's facts, numbered 1, 2, 3, … per project by `position`. */
export const facts = sqliteTable(
  'facts',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, {onDelete: 'cascade'}),
    key: text('key').notNull(),
    label: text('label').notNull(),
    value: text('value').notNull(),
    position: integer('position').notNull(),
    ...stamps(),
  },
  t => [
    uniqueIndex('facts_project_key').on(t.projectId, t.key),
    index('facts_project_position').on(t.projectId, t.position),
  ],
);

/** Which labels each fact is about, in the order they were given. */
export const factLabels = sqliteTable(
  'fact_labels',
  {
    factId: text('fact_id')
      .notNull()
      .references(() => facts.id, {onDelete: 'cascade'}),
    labelId: text('label_id')
      .notNull()
      .references(() => labels.id, {onDelete: 'cascade'}),
    position: integer('position').notNull(),
  },
  t => [primaryKey({columns: [t.factId, t.labelId]})],
);

/** A project's envs: the .env files a task can get in place of its own. */
export const envs = sqliteTable(
  'project_envs',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, {onDelete: 'cascade'}),
    name: text('name').notNull(),
    /** Only ever read whole, so they are kept as one value. */
    files: text('files', {mode: 'json'}).$type<EnvFile[]>().notNull(),
    ...stamps(),
  },
  t => [uniqueIndex('project_envs_name').on(t.projectId, t.name)],
);

/** The files git ignores that a project's tasks get, each by its path. */
export const projectFiles = sqliteTable(
  'project_files',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, {onDelete: 'cascade'}),
    path: text('path').notNull(),
    ...stamps(),
  },
  t => [uniqueIndex('project_files_path').on(t.projectId, t.path)],
);

/** What a task can get at a file's path in place of the project's own. */
export const fileVersions = sqliteTable(
  'project_file_versions',
  {
    id: text('id').primaryKey(),
    fileId: text('file_id')
      .notNull()
      .references(() => projectFiles.id, {onDelete: 'cascade'}),
    name: text('name').notNull(),
    content: blob('content', {mode: 'buffer'}).notNull(),
    ...stamps(),
  },
  t => [uniqueIndex('project_file_versions_name').on(t.fileId, t.name)],
);

/** The workflows projects' boards run on. */
export const workflows = sqliteTable('workflows', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  ...stamps(),
});

/** A workflow's columns, left to right by `position`. */
export const columns = sqliteTable(
  'workflow_columns',
  {
    id: text('id').primaryKey(),
    workflowId: text('workflow_id')
      .notNull()
      .references(() => workflows.id, {onDelete: 'cascade'}),
    name: text('name').notNull(),
    position: integer('position').notNull(),
    category: text('category').$type<ColumnCategory>().notNull(),
    color: text('color').$type<ColumnColor>().notNull(),
    ...stamps(),
  },
  t => [uniqueIndex('workflow_columns_position').on(t.workflowId, t.position)],
);

/** A workflow's named agents, in its list's order by `position`. */
export const workflowAgents = sqliteTable(
  'workflow_agents',
  {
    id: text('id').primaryKey(),
    workflowId: text('workflow_id')
      .notNull()
      .references(() => workflows.id, {onDelete: 'cascade'}),
    name: text('name').notNull(),
    position: integer('position').notNull(),
    agent: text('agent').notNull(),
    mode: text('mode'),
    model: text('model'),
    effort: text('effort'),
    instructions: text('instructions').notNull(),
    autoCompact: text('auto_compact', {mode: 'json'}).$type<AutoCompact>(),
    ...stamps(),
  },
  t => [uniqueIndex('workflow_agents_position').on(t.workflowId, t.position)],
);

/** A workflow's graph: its nodes. */
export const workflowNodes = sqliteTable(
  'workflow_nodes',
  {
    id: text('id').primaryKey(),
    workflowId: text('workflow_id')
      .notNull()
      .references(() => workflows.id, {onDelete: 'cascade'}),
    kind: text('kind').$type<NodeKind>().notNull(),
    type: text('type').notNull(),
    /** Only ever read whole, so it is kept as one value. */
    config: text('config', {mode: 'json'})
      .$type<Record<string, unknown>>()
      .notNull(),
    x: real('x').notNull(),
    y: real('y').notNull(),
    ...stamps(),
  },
  t => [index('workflow_nodes_workflow').on(t.workflowId)],
);

/** A workflow's graph: the wires between its nodes. */
export const wires = sqliteTable(
  'workflow_wires',
  {
    id: text('id').primaryKey(),
    workflowId: text('workflow_id')
      .notNull()
      .references(() => workflows.id, {onDelete: 'cascade'}),
    fromNodeId: text('from_node_id')
      .notNull()
      .references(() => workflowNodes.id, {onDelete: 'cascade'}),
    fromPort: text('from_port').$type<NodePort>().notNull(),
    toNodeId: text('to_node_id')
      .notNull()
      .references(() => workflowNodes.id, {onDelete: 'cascade'}),
    ...stamps(),
  },
  t => [
    uniqueIndex('workflow_wires_link').on(t.fromNodeId, t.fromPort, t.toNodeId),
  ],
);

/** A project's tasks, numbered 1, 2, 3, … per project: each a dev plan. */
export const tasks = sqliteTable(
  'tasks',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, {onDelete: 'cascade'}),
    number: integer('number').notNull(),
    title: text('title').notNull(),
    overview: text('overview').notNull(),
    /** Changed whole, so it is kept as one list. */
    scope: text('scope', {mode: 'json'}).$type<ScopeRow[]>().notNull(),
    leftOut: text('left_out').notNull(),
    type: text('type').$type<TaskType>().notNull(),
    cancelledAt: time('cancelled_at'),
    worktreePath: text('worktree_path'),
    archivedAt: time('archived_at'),
    cleaning: text('cleaning', {mode: 'json'}).$type<TaskCleaning>(),
    fromBranch: text('from_branch'),
    // A column can't go while tickets are in it. Checked at the end of the
    // statement, not at once like 'restrict'.
    columnId: text('column_id').references(() => columns.id, {
      onDelete: 'no action',
    }),
    lastAgentId: text('last_agent_id').references(() => workflowAgents.id, {
      onDelete: 'set null',
    }),
    sendCounts: text('send_counts', {mode: 'json'})
      .$type<Record<string, number>>()
      .notNull(),
    heldSends: text('held_send', {mode: 'json'}).$type<HeldSend[]>(),
    envId: text('env_id').references(() => envs.id, {onDelete: 'set null'}),
    envBy: text('env_by', {mode: 'json'}).$type<PickedBy>(),
    filePicks: text('file_picks', {mode: 'json'}).$type<FilePick[]>().notNull(),
    ...stamps(),
  },
  t => [
    uniqueIndex('tasks_project_number').on(t.projectId, t.number),
    index('tasks_project').on(t.projectId, t.createdAt),
    index('tasks_column').on(t.columnId),
  ],
);

/** Which tasks each task needs done first, in the order they were given. */
export const taskNeeds = sqliteTable(
  'task_needs',
  {
    taskId: text('task_id')
      .notNull()
      .references(() => tasks.id, {onDelete: 'cascade'}),
    needsId: text('needs_id')
      .notNull()
      .references(() => tasks.id, {onDelete: 'cascade'}),
    position: integer('position').notNull(),
  },
  t => [
    primaryKey({columns: [t.taskId, t.needsId]}),
    index('task_needs_needs').on(t.needsId),
  ],
);

/** A task's questions, numbered Q1, Q2, … per task. */
export const questions = sqliteTable(
  'questions',
  {
    id: text('id').primaryKey(),
    taskId: text('task_id')
      .notNull()
      .references(() => tasks.id, {onDelete: 'cascade'}),
    number: integer('number').notNull(),
    text: text('text').notNull(),
    /** Nothing looks inside them, so they're kept as one list. */
    options: text('options', {mode: 'json'})
      .$type<QuestionOption[]>()
      .notNull(),
    multiple: integer('multiple', {mode: 'boolean'}).notNull(),
    chosenOptions: text('chosen_options', {mode: 'json'})
      .$type<number[]>()
      .notNull(),
    customAnswer: text('custom_answer'),
    answeredAt: time('answered_at'),
    skippedAt: time('skipped_at'),
    toldAnswer: text('told_answer'),
    workItemId: text('work_item_id').references(() => workItems.id, {
      onDelete: 'set null',
    }),
    sessionId: text('session_id').references(() => sessions.id, {
      onDelete: 'set null',
    }),
    ...stamps(),
  },
  t => [uniqueIndex('questions_task_number').on(t.taskId, t.number)],
);

/** A task's milestones, numbered M1, M2, … per task. */
export const milestones = sqliteTable(
  'milestones',
  {
    id: text('id').primaryKey(),
    taskId: text('task_id')
      .notNull()
      .references(() => tasks.id, {onDelete: 'cascade'}),
    number: integer('number').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull(),
    ...stamps(),
  },
  t => [uniqueIndex('milestones_task_number').on(t.taskId, t.number)],
);

/** A task's goals, numbered G1, G2, … per task. */
export const goals = sqliteTable(
  'goals',
  {
    id: text('id').primaryKey(),
    taskId: text('task_id')
      .notNull()
      .references(() => tasks.id, {onDelete: 'cascade'}),
    number: integer('number').notNull(),
    text: text('text').notNull(),
    description: text('description').notNull(),
    ...stamps(),
  },
  t => [uniqueIndex('goals_task_number').on(t.taskId, t.number)],
);

/** A task's work items, numbered W1, W2, … per task, in the order they're done. */
export const workItems = sqliteTable(
  'work_items',
  {
    id: text('id').primaryKey(),
    taskId: text('task_id')
      .notNull()
      .references(() => tasks.id, {onDelete: 'cascade'}),
    number: integer('number').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull(),
    status: text('status').$type<WorkItemStatus>().notNull(),
    request: text('request'),
    milestoneId: text('milestone_id').references(() => milestones.id, {
      onDelete: 'set null',
    }),
    outcome: text('outcome'),
    ...stamps(),
  },
  t => [uniqueIndex('work_items_task_number').on(t.taskId, t.number)],
);

/** What the person says about lines of a task's changes, numbered C1, C2, … per task. */
export const codeComments = sqliteTable(
  'code_comments',
  {
    id: text('id').primaryKey(),
    taskId: text('task_id')
      .notNull()
      .references(() => tasks.id, {onDelete: 'cascade'}),
    number: integer('number').notNull(),
    workItemId: text('work_item_id').references(() => workItems.id, {
      onDelete: 'set null',
    }),
    path: text('path').notNull(),
    /** Nothing looks inside it, so it's kept as one value. */
    place: text('place', {mode: 'json'}).$type<CommentPlace>().notNull(),
    text: text('text').notNull(),
    askedAt: time('asked_at'),
    doneAt: time('done_at'),
    outcome: text('outcome'),
    ...stamps(),
  },
  t => [uniqueIndex('code_comments_task_number').on(t.taskId, t.number)],
);

/** A work item's test cases, numbered T1, T2, … per work item. */
export const testCases = sqliteTable(
  'test_cases',
  {
    id: text('id').primaryKey(),
    workItemId: text('work_item_id')
      .notNull()
      .references(() => workItems.id, {onDelete: 'cascade'}),
    number: integer('number').notNull(),
    text: text('text').notNull(),
    expected: text('expected').notNull(),
    status: text('status').$type<TestStatus>().notNull(),
    note: text('note'),
    ...stamps(),
  },
  t => [uniqueIndex('test_cases_work_item_number').on(t.workItemId, t.number)],
);

/** Which goals each work item serves. */
export const workItemGoals = sqliteTable(
  'work_item_goals',
  {
    workItemId: text('work_item_id')
      .notNull()
      .references(() => workItems.id, {onDelete: 'cascade'}),
    goalId: text('goal_id')
      .notNull()
      .references(() => goals.id, {onDelete: 'cascade'}),
    position: integer('position').notNull(),
  },
  t => [primaryKey({columns: [t.workItemId, t.goalId]})],
);

/** Which of the project's labels each work item is about, in the order given. */
export const workItemLabels = sqliteTable(
  'work_item_labels',
  {
    workItemId: text('work_item_id')
      .notNull()
      .references(() => workItems.id, {onDelete: 'cascade'}),
    labelId: text('label_id')
      .notNull()
      .references(() => labels.id, {onDelete: 'cascade'}),
    position: integer('position').notNull(),
  },
  t => [primaryKey({columns: [t.workItemId, t.labelId]})],
);

/**
 * A conversation with an agent. The agent's own id lets it be resumed. A chat
 * with no project has no project id.
 */
export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').references(() => projects.id, {
      onDelete: 'cascade',
    }),
    taskId: text('task_id').references(() => tasks.id, {onDelete: 'cascade'}),
    story: integer('story', {mode: 'boolean'}).notNull(),
    agentId: text('agent_id').references(() => workflowAgents.id, {
      onDelete: 'set null',
    }),
    agent: text('agent').notNull(),
    agentSessionId: text('agent_session_id'),
    clearedAt: time('cleared_at'),
    told: text('told', {mode: 'json'}).$type<Record<string, string>>(),
    mode: text('mode'),
    model: text('model'),
    effort: text('effort'),
    autoCompact: text('auto_compact', {mode: 'json'}).$type<AutoCompact>(),
    ...stamps(),
  },
  t => [
    index('sessions_project').on(t.projectId, t.createdAt),
    index('sessions_task').on(t.taskId, t.createdAt),
    index('sessions_agent').on(t.agentId, t.taskId),
  ],
);

/** A session's log, numbered 1, 2, 3, … per session by `seq`. Never changed. */
export const sessionEvents = sqliteTable(
  'session_events',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, {onDelete: 'cascade'}),
    seq: integer('seq').notNull(),
    createdAt: time('created_at').notNull(),
    type: text('type').notNull(),
    data: text('data', {mode: 'json'}).notNull(),
    workItemId: text('work_item_id').references(() => workItems.id, {
      onDelete: 'set null',
    }),
  },
  t => [
    uniqueIndex('session_events_seq').on(t.sessionId, t.seq),
    index('session_events_work_item').on(t.workItemId, t.createdAt),
  ],
);
