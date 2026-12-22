import type {NodeKind, NodePort} from '@tukod/infra-db';

/** Every event a workflow's graph can start from. Its task comes out. */
export const EVENT_TYPES = [
  'task_created',
  'before_task_moved',
  'task_moved',
  'session_finished',
  'session_stuck',
  'question_asked',
  'comment_added',
] as const;

/** Every condition: the task in, and out on true or false. */
export const CONDITION_TYPES = [
  'column_is',
  'moved_by',
  'agent_is',
  'task_is',
  'work_items_done',
  'test_cases_pass',
  'has_tag',
  'touches_files',
  'column_has_room',
] as const;

/** Every action: it does its one thing, and passes the task on. */
export const ACTION_TYPES = [
  'do_work_items',
  'send',
  'move',
  'refuse',
  'clear_session',
] as const;

export type EventType = (typeof EVENT_TYPES)[number];
export type ConditionType = (typeof CONDITION_TYPES)[number];
export type ActionType = (typeof ACTION_TYPES)[number];
export type NodeType = EventType | ConditionType | ActionType;

/** What one kind of node is, for the editor and the runner. */
export interface NodeTypeInfo {
  type: NodeType;
  kind: NodeKind;
  /** Its name in the editor, like "On task moved". */
  label: string;
  /** What it does, in a line. */
  description: string;
  /** Its ways out. Refuse has none: it ends the chain. */
  ports: NodePort[];
  /** What a new one is set to. */
  defaults: Record<string, unknown>;
  /** The blanks a message after it can fill in from it, besides the task's. */
  blanks: string[];
}

const event = (
  type: EventType,
  label: string,
  description: string,
  blanks: string[] = [],
  defaults: Record<string, unknown> = {},
): NodeTypeInfo => ({
  type,
  kind: 'event',
  label,
  description,
  ports: ['out'],
  defaults,
  blanks,
});

const condition = (
  type: ConditionType,
  label: string,
  description: string,
  defaults: Record<string, unknown> = {},
): NodeTypeInfo => ({
  type,
  kind: 'condition',
  label,
  description,
  ports: ['true', 'false'],
  defaults,
  blanks: [],
});

const action = (
  type: ActionType,
  label: string,
  description: string,
  defaults: Record<string, unknown>,
  ports: NodePort[] = ['out'],
): NodeTypeInfo => ({
  type,
  kind: 'action',
  label,
  description,
  ports,
  defaults,
  blanks: [],
});

/** Every node a workflow can have, by type. */
export const NODE_TYPES: Readonly<Record<NodeType, NodeTypeInfo>> = {
  task_created: event('task_created', 'On task created', 'A task is made.'),
  before_task_moved: event(
    'before_task_moved',
    'Before task moved',
    'A task is about to move, by a drag, an agent or a Move. Its chain may only check conditions and refuse.',
    ['from', 'to', 'by'],
  ),
  task_moved: event(
    'task_moved',
    'On task moved',
    'A task moved to another column.',
    ['from', 'to', 'by'],
  ),
  session_finished: event(
    'session_finished',
    'On session finished',
    "A named agent did what a Send told it, with nothing waiting on the person. Answering a comment doesn't count, nor do work items: Do work items goes on by itself.",
    ['reply', 'agent'],
    {agentId: null},
  ),
  session_stuck: event(
    'session_stuck',
    'On session stuck',
    "A named agent's turn ended with an error, a refusal or a limit.",
    ['reason', 'agent'],
    {agentId: null},
  ),
  question_asked: event(
    'question_asked',
    'On question asked',
    'A named agent asked the person something.',
    ['question', 'agent'],
    {agentId: null},
  ),
  comment_added: event(
    'comment_added',
    'On comment added',
    'The person commented on a task.',
    ['comment'],
  ),

  column_is: condition(
    'column_is',
    'Column is',
    'Where the task is, or is moving from or to.',
    {columnId: null, which: 'in'},
  ),
  moved_by: condition(
    'moved_by',
    'Moved by',
    'Who moved it: the person, the workflow, or an agent.',
    {by: 'person'},
  ),
  agent_is: condition(
    'agent_is',
    'Agent is',
    'Which named agent the event came from.',
    {agentId: null},
  ),
  task_is: condition(
    'task_is',
    'Task is',
    'What its agents are doing: working, idle, waiting on the person, or stuck.',
    {state: 'idle'},
  ),
  work_items_done: condition(
    'work_items_done',
    'Work items done',
    'All of its work items are done, with none asked to change since.',
  ),
  test_cases_pass: condition(
    'test_cases_pass',
    'Test cases pass',
    "Its work items' test cases are marked passed: all of them, or at least some.",
    {atLeast: null},
  ),
  has_tag: condition(
    'has_tag',
    'Has tag',
    'One of its work items is about this tag.',
    {tag: ''},
  ),
  touches_files: condition(
    'touches_files',
    'Touches files',
    'Its changes touch files like this, such as src/db/**.',
    {pattern: ''},
  ),
  column_has_room: condition(
    'column_has_room',
    'Column has room',
    'Fewer tasks than this are in a column: a cap on how many run at once.',
    {columnId: null, max: 3},
  ),

  do_work_items: action(
    'do_work_items',
    'Do work items',
    "Has a named agent do the task's unfinished work items, one after another, then goes on once all are done.",
    {agentId: null, text: ''},
  ),
  send: action(
    'send',
    'Send',
    "Tells a named agent something about the task: one you pick, or the agent of the column it's in.",
    {to: 'agent', agentId: null, text: ''},
  ),
  move: action(
    'move',
    'Move',
    'Moves a task to a column: this one, the next one waiting in a column, or one by number.',
    {columnId: null, target: 'this', fromColumnId: null, number: null},
  ),
  refuse: action(
    'refuse',
    'Refuse',
    'Stops the move about to happen, saying why. Only after Before task moved.',
    {reason: ''},
    [],
  ),
  clear_session: action(
    'clear_session',
    'Clear session',
    "Ends a named agent's conversation for the task, so the next message to it starts a new one.",
    {agentId: null},
  ),
};

/** Whether `type` names a node a workflow can have. */
export function isNodeType(type: string): type is NodeType {
  return Object.hasOwn(NODE_TYPES, type);
}

/**
 * The blocks of context a message can carry, each read as it is when it's
 * sent: the project's details, its rules, the task, and the work item being
 * done.
 */
export const CONTEXT_BLANKS = ['project', 'rules', 'task', 'item'] as const;

/** The blanks a message can always fill in, from the task and its project. */
export const TASK_BLANKS = [
  'task.key',
  'task.title',
  'task.type',
  'task.slug',
  'project.key',
  'project.name',
] as const;

/** The blanks only Do work items fills in, from the work item being done. */
export const ITEM_BLANKS = [
  'item.number',
  'item.title',
  'item.description',
  'item.slug',
] as const;
