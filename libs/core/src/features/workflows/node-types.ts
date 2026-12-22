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

/** Every check: the task in, and out on yes or no. */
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
  /** Its name in the editor, like "Task moved". */
  label: string;
  /** What it does, in a line. */
  description: string;
  /** Its ways out. Block the move has none: it ends the chain. */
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
  ports: ['yes', 'no'],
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
  task_created: event('task_created', 'Task created', 'A task is made.'),
  before_task_moved: event(
    'before_task_moved',
    'Before task moved',
    'A task is about to move, by a drag, an agent or a Move. Its chain may only check things and block the move.',
    ['from', 'to', 'by', 'left'],
  ),
  task_moved: event(
    'task_moved',
    'Task moved',
    'A task moved to another column.',
    ['from', 'to', 'by'],
  ),
  session_finished: event(
    'session_finished',
    'Agent finished',
    "An agent is through with what a Send told it, or finished a work item, and isn't waiting on you. Only answering a comment doesn't count.",
    ['reply', 'agent'],
    {agentId: null},
  ),
  session_stuck: event(
    'session_stuck',
    'Agent failed',
    "An agent's turn ended with an error, a refusal or a limit.",
    ['reason', 'agent'],
    {agentId: null},
  ),
  question_asked: event(
    'question_asked',
    'Agent asked you something',
    'An agent asked you a question about a task.',
    ['question', 'agent'],
    {agentId: null},
  ),
  comment_added: event(
    'comment_added',
    'Comment added',
    'You commented on a task. An agent answers it anyway: this is for anything more.',
    ['comment'],
  ),

  column_is: condition(
    'column_is',
    'Is it in…?',
    'Where the task is, or is moving from or to: one of the columns you pick.',
    {columnIds: [], which: 'in'},
  ),
  moved_by: condition(
    'moved_by',
    'Moved by…?',
    'Who moved it: you, the workflow, or an agent.',
    {by: 'person'},
  ),
  agent_is: condition(
    'agent_is',
    'Was it this agent?',
    'The agent it came from is one of those you pick.',
    {agentIds: []},
  ),
  task_is: condition(
    'task_is',
    'Are its agents…?',
    'What its agents are doing: working, idle, waiting on you, or stuck.',
    {state: 'idle'},
  ),
  work_items_done: condition(
    'work_items_done',
    'All work items done?',
    'All of its work items are done, with none asked to change since.',
  ),
  test_cases_pass: condition(
    'test_cases_pass',
    'Test cases passed?',
    "Its work items' test cases are marked passed: all of them, or at least some.",
    {atLeast: null},
  ),
  has_tag: condition(
    'has_tag',
    'Has the tag…?',
    'One of its work items has one of these tags.',
    {tags: []},
  ),
  touches_files: condition(
    'touches_files',
    'Touches files…?',
    'Its changes touch files like one of these, such as src/db/**.',
    {patterns: []},
  ),
  column_has_room: condition(
    'column_has_room',
    'Room in the column?',
    'Fewer tasks than this are in a column: a cap on how many run at once.',
    {columnId: null, max: 3},
  ),

  send: action(
    'send',
    'Send',
    'Tells an agent something about the task, as if you typed it to them.',
    {agentId: null, text: ''},
  ),
  move: action(
    'move',
    'Move',
    'Moves a task to a column: this one, the next one waiting in a column, or one by number.',
    {columnId: null, target: 'this', fromColumnId: null, number: null},
  ),
  refuse: action(
    'refuse',
    'Block the move',
    'Stops the move about to happen, saying why. Only after Before task moved.',
    {reason: 'Finish first: {left}'},
    [],
  ),
  clear_session: action(
    'clear_session',
    'Start a new conversation',
    "Ends an agent's conversation on the task, so the next message to it starts a new one.",
    {agentId: null},
  ),
};

/** Whether `type` names a node a workflow can have. */
export function isNodeType(type: string): type is NodeType {
  return Object.hasOwn(NODE_TYPES, type);
}

/**
 * The blocks an agent's instructions can have, each read as it is when the
 * agent starts on a task: what tukod tells it, the project's details, its
 * rules, and the task.
 */
export const INSTRUCTION_BLOCKS = [
  'tukod',
  'project',
  'rules',
  'task',
] as const;

/** What a new agent's instructions are: every block. */
export const NEW_AGENT_INSTRUCTIONS = INSTRUCTION_BLOCKS.map(
  name => `{${name}}`,
).join('\n\n');

/** The blanks instructions and messages can always fill in, from the task and its project. */
export const TASK_BLANKS = [
  'task.key',
  'task.title',
  'task.type',
  'task.slug',
  'project.key',
  'project.name',
] as const;
