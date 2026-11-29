// The SQLite tables, as Drizzle `sqliteTable(...)` definitions. Private to this
// adapter. After changing this file, see CLAUDE.md's Database section.
import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import type {
  ColumnCategory,
  ColumnSession,
  ColumnKind,
  QuestionOption,
  TaskType,
  TestStatus,
  TransitionTrigger,
  WorkflowAction,
} from '../../types';

const time = (name: string) => integer(name, {mode: 'timestamp_ms'});

/** When a row was made and last changed. Every table that changes has both. */
const stamps = () => ({
  createdAt: time('created_at').notNull(),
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

/** A project's tags, for its facts and work items to be about. */
export const tags = sqliteTable(
  'tags',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, {onDelete: 'cascade'}),
    name: text('name').notNull(),
    ...stamps(),
  },
  t => [uniqueIndex('tags_project_name').on(t.projectId, t.name)],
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

/** Which tags each fact is about, in the order they were given. */
export const factTags = sqliteTable(
  'fact_tags',
  {
    factId: text('fact_id')
      .notNull()
      .references(() => facts.id, {onDelete: 'cascade'}),
    tagId: text('tag_id')
      .notNull()
      .references(() => tags.id, {onDelete: 'cascade'}),
    position: integer('position').notNull(),
  },
  t => [primaryKey({columns: [t.factId, t.tagId]})],
);

/** Actions are only ever read whole, so a list of them is kept as one value. */
const actions = (name: string) =>
  text(name, {mode: 'json'}).$type<WorkflowAction[]>().notNull();

/**
 * Saved workflows, and tasks' boards: each board is a task's own copy of a
 * saved workflow.
 */
export const workflows = sqliteTable(
  'workflows',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    taskId: text('task_id').references(() => tasks.id, {onDelete: 'cascade'}),
    ...stamps(),
  },
  t => [uniqueIndex('workflows_task').on(t.taskId)],
);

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
    x: real('x').notNull(),
    y: real('y').notNull(),
    kind: text('kind').$type<ColumnKind>().notNull(),
    category: text('category').$type<ColumnCategory>().notNull(),
    prompt: text('prompt').notNull(),
    canEdit: integer('can_edit', {mode: 'boolean'}).notNull(),
    session: text('session').$type<ColumnSession>().notNull(),
    onEnter: actions('on_enter'),
    onLeave: actions('on_leave'),
    ...stamps(),
  },
  t => [uniqueIndex('workflow_columns_position').on(t.workflowId, t.position)],
);

/** A workflow's transitions: one way each, at most one per pair of columns. */
export const transitions = sqliteTable(
  'workflow_transitions',
  {
    id: text('id').primaryKey(),
    workflowId: text('workflow_id')
      .notNull()
      .references(() => workflows.id, {onDelete: 'cascade'}),
    fromColumnId: text('from_column_id')
      .notNull()
      .references(() => columns.id, {onDelete: 'cascade'}),
    toColumnId: text('to_column_id')
      .notNull()
      .references(() => columns.id, {onDelete: 'cascade'}),
    name: text('name').notNull(),
    trigger: text('trigger').$type<TransitionTrigger>().notNull(),
    prompt: text('prompt').notNull(),
    formLabel: text('form_label'),
    before: actions('before'),
    after: actions('after'),
    ...stamps(),
  },
  t => [
    uniqueIndex('workflow_transitions_pair').on(t.fromColumnId, t.toColumnId),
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
    goal: text('goal').notNull(),
    scope: text('scope').notNull(),
    type: text('type').$type<TaskType>().notNull(),
    cancelledAt: time('cancelled_at'),
    worktreePath: text('worktree_path'),
    ...stamps(),
  },
  t => [
    uniqueIndex('tasks_project_number').on(t.projectId, t.number),
    index('tasks_project').on(t.projectId, t.createdAt),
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
    // A column can't go while work items are in it. Checked at the end of the
    // statement, not at once like 'restrict', so a task that goes with its
    // board and its work items together still can.
    columnId: text('column_id').references(() => columns.id, {
      onDelete: 'no action',
    }),
    milestoneId: text('milestone_id').references(() => milestones.id, {
      onDelete: 'set null',
    }),
    approvedAt: time('approved_at'),
    outcome: text('outcome'),
    pendingTransitionId: text('pending_transition_id').references(
      () => transitions.id,
      {onDelete: 'set null'},
    ),
    ...stamps(),
  },
  t => [uniqueIndex('work_items_task_number').on(t.taskId, t.number)],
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

/** Which questions each work item waits on. */
export const workItemQuestions = sqliteTable(
  'work_item_questions',
  {
    workItemId: text('work_item_id')
      .notNull()
      .references(() => workItems.id, {onDelete: 'cascade'}),
    questionId: text('question_id')
      .notNull()
      .references(() => questions.id, {onDelete: 'cascade'}),
    position: integer('position').notNull(),
  },
  t => [primaryKey({columns: [t.workItemId, t.questionId]})],
);

/** Which of the project's tags each work item is about, in the order given. */
export const workItemTags = sqliteTable(
  'work_item_tags',
  {
    workItemId: text('work_item_id')
      .notNull()
      .references(() => workItems.id, {onDelete: 'cascade'}),
    tagId: text('tag_id')
      .notNull()
      .references(() => tags.id, {onDelete: 'cascade'}),
    position: integer('position').notNull(),
  },
  t => [primaryKey({columns: [t.workItemId, t.tagId]})],
);

/** A conversation with an agent. The agent's own id lets it be resumed. */
export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, {onDelete: 'cascade'}),
    workItemId: text('work_item_id').references(() => workItems.id, {
      onDelete: 'cascade',
    }),
    columnId: text('column_id').references(() => columns.id, {
      onDelete: 'set null',
    }),
    agent: text('agent').notNull(),
    agentSessionId: text('agent_session_id'),
    ...stamps(),
  },
  t => [
    index('sessions_project').on(t.projectId, t.createdAt),
    index('sessions_work_item').on(t.workItemId, t.createdAt),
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
  },
  t => [uniqueIndex('session_events_seq').on(t.sessionId, t.seq)],
);
