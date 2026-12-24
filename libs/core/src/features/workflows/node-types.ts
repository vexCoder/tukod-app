import type {
  ColumnRecord,
  NodeKind,
  NodePort,
  WorkflowNodeRecord,
} from '@tukod/infra-db';

/** What a task, or one of its agents, is doing. */
export const TASK_STATES = ['working', 'waiting', 'paused', 'idle'] as const;

export type TaskStateName = (typeof TASK_STATES)[number];

/** A switch's way out for everything that isn't one of its ticked choices: Else in the editor. */
export const OTHER = 'other';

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

/** Every check: the task in, and out on yes or no, or by a choice. */
export const CONDITION_TYPES = [
  'column_is',
  'moved_by',
  'agent_is',
  'task_is',
  'work_items_done',
  'test_cases_pass',
  'has_label',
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
  /** Its name in the editor, like "On task moved". */
  label: string;
  /** What it does, in a line. */
  description: string;
  /**
   * Its ways out. Block has none: it ends the chain. A switch has one more
   * for each choice ticked in it: see `portsOf`.
   */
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

/** A switch: out by the choice it is, or else by `other`. */
const choice = (
  type: ConditionType,
  label: string,
  description: string,
  defaults: Record<string, unknown>,
): NodeTypeInfo => ({
  ...condition(type, label, description, defaults),
  ports: [OTHER],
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
    'On before move',
    'A task is about to move, by a drag, an agent or a Move. Its chain may only check things and block the move.',
    ['from', 'to', 'by', 'left'],
  ),
  task_moved: event(
    'task_moved',
    'On task moved',
    'A task moved to another column.',
    ['from', 'to', 'by'],
  ),
  session_finished: event(
    'session_finished',
    'On agent finished',
    "An agent at a task's work stopped, whatever for: it is through, waits on you, or is paused. Which status? tells which. Only answering a comment doesn't count.",
    ['reply', 'agent'],
    {agentId: null},
  ),
  session_stuck: event(
    'session_stuck',
    'On agent failed',
    "An agent's turn ended with an error, a refusal or a limit.",
    ['reason', 'agent'],
    {agentId: null},
  ),
  question_asked: event(
    'question_asked',
    'On agent question',
    'An agent asked you a question about a task.',
    ['question', 'agent'],
    {agentId: null},
  ),
  comment_added: event(
    'comment_added',
    'On comment added',
    'You commented on a task. An agent answers it anyway: this is for anything more.',
    ['comment'],
  ),

  column_is: choice(
    'column_is',
    'Which column?',
    'Goes out by the column the task moved to, moved from, or is in. The ones not ticked go out by Else.',
    {columnIds: [], which: 'in'},
  ),
  moved_by: condition(
    'moved_by',
    'Moved by?',
    'Who moved it: you, the workflow, or an agent.',
    {by: 'person'},
  ),
  agent_is: condition(
    'agent_is',
    'From agent?',
    'The agent it came from is one of those you pick.',
    {agentIds: []},
  ),
  task_is: choice(
    'task_is',
    'Which status?',
    'Goes out by what the agent it came from is doing, or all of its agents: working, waiting on you, paused, or idle. The ones not ticked go out by Else.',
    {states: [...TASK_STATES]},
  ),
  work_items_done: condition(
    'work_items_done',
    'Work items done?',
    'All of its work items are done, with none asked to change since.',
  ),
  test_cases_pass: condition(
    'test_cases_pass',
    'Test cases passed?',
    "Its work items' test cases are marked passed: all of them, or at least some.",
    {atLeast: null},
  ),
  has_label: condition(
    'has_label',
    'Has label?',
    'One of its work items has one of these labels.',
    {labels: []},
  ),
  touches_files: condition(
    'touches_files',
    'Touches files?',
    'Its changes touch files like one of these, such as src/db/**.',
    {patterns: []},
  ),
  column_has_room: condition(
    'column_has_room',
    'Column has room?',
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
    'Block',
    'Stops the move about to happen, saying why. Only after On before move.',
    {reason: 'Finish first: {left}'},
    [],
  ),
  clear_session: action(
    'clear_session',
    'Reset',
    "Ends an agent's conversation on the task, so the next message to it starts a new one.",
    {agentId: null},
  ),
};

/** The setting each switch keeps its ticked choices in. */
const TICKED: Partial<Record<NodeType, string>> = {
  column_is: 'columnIds',
  task_is: 'states',
};

/**
 * A node's ways out as it is set: for a switch, one for each choice ticked,
 * the columns in the board's order, and `other` last. A column that is gone
 * has none.
 */
export function portsOf(
  {type, config}: Pick<WorkflowNodeRecord, 'type' | 'config'>,
  columns: ReadonlyArray<Pick<ColumnRecord, 'id'>>,
): NodePort[] {
  if (!isNodeType(type)) return [];
  const setting = TICKED[type];
  const {ports} = NODE_TYPES[type];
  if (setting === undefined) return ports;
  const ticked = config[setting];
  const choices: readonly string[] =
    type === 'column_is' ? columns.map(c => c.id) : TASK_STATES;
  return [
    ...choices.filter(c => Array.isArray(ticked) && ticked.includes(c)),
    ...ports,
  ];
}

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
