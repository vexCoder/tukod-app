import type {NodeKind, NodePort} from '@tukod/infra-db';

/** Every event a workflow's graph can start from. */
export const EVENT_TYPES = [
  'start',
  'item_created',
  'before_item_moved',
  'item_moved',
  'session_finished',
  'session_stuck',
  'question_asked',
  'comment_added',
  'start_requested',
  'end',
] as const;

/** Every condition: the work item in, and out on true or false. */
export const CONDITION_TYPES = [
  'column_is',
  'moved_by',
  'agent_is',
  'item_is',
  'test_cases_pass',
  'has_tag',
  'touches_files',
  'column_has_room',
] as const;

/** Every action: it does its one thing, and passes the work item on. */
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
  /** Its name in the editor, like "On item moved". */
  label: string;
  /** What it does, in a line. */
  description: string;
  /** Its ways out. Refuse has none: it ends the chain. */
  ports: NodePort[];
  /** What a new one is set to. */
  defaults: Record<string, unknown>;
  /** One that is always on the canvas, once, and can't be removed. */
  fixed: boolean;
  /** The blanks a Send after it can fill in from it, besides the work item's. */
  blanks: string[];
}

const event = (
  type: EventType,
  label: string,
  description: string,
  blanks: string[] = [],
  defaults: Record<string, unknown> = {},
  fixed = false,
): NodeTypeInfo => ({
  type,
  kind: 'event',
  label,
  description,
  ports: ['out'],
  defaults,
  fixed,
  blanks,
});

const condition = (
  type: ConditionType,
  label: string,
  description: string,
  defaults: Record<string, unknown>,
): NodeTypeInfo => ({
  type,
  kind: 'condition',
  label,
  description,
  ports: ['true', 'false'],
  defaults,
  fixed: false,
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
  fixed: false,
  blanks: [],
});

/** Every node a workflow can have, by type. */
export const NODE_TYPES: Readonly<Record<NodeType, NodeTypeInfo>> = {
  start: event(
    'start',
    'Start',
    'You press Play on a work item in the column it watches, or a chat starts it.',
    [],
    {columnId: null},
    true,
  ),
  item_created: event(
    'item_created',
    'On item created',
    'A work item is made, with its task or added later.',
  ),
  before_item_moved: event(
    'before_item_moved',
    'Before item moved',
    'A work item is about to move, by a drag or a Move. Its chain may only check conditions and refuse.',
    ['from', 'to', 'by'],
  ),
  item_moved: event(
    'item_moved',
    'On item moved',
    'A work item moved to another column.',
    ['from', 'to', 'by'],
  ),
  session_finished: event(
    'session_finished',
    'On session finished',
    "A named agent's turn ended normally, with nothing waiting on the person.",
    ['reply', 'note', 'agent'],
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
    'The person commented on a work item.',
    ['comment'],
  ),
  start_requested: event(
    'start_requested',
    'On start requested',
    "An agent asked for another work item to be started. It's that work item that comes out.",
    ['by'],
  ),
  end: event(
    'end',
    'End',
    'The person approves the task, before its folders go. No work item comes out.',
    [],
    {},
    true,
  ),

  column_is: condition(
    'column_is',
    'Column is',
    'Where the work item is, or is moving from or to.',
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
  item_is: condition(
    'item_is',
    'Item is',
    'What its agents are doing: working, idle, waiting on the person, or stuck.',
    {state: 'idle'},
  ),
  test_cases_pass: condition(
    'test_cases_pass',
    'Test cases pass',
    'Its test cases are marked passed: all of them, or at least some.',
    {atLeast: null},
  ),
  has_tag: condition('has_tag', 'Has tag', 'It is about this tag.', {tag: ''}),
  touches_files: condition(
    'touches_files',
    'Touches files',
    'Its changes touch files like this, such as src/db/**.',
    {pattern: ''},
  ),
  column_has_room: condition(
    'column_has_room',
    'Column has room',
    'Fewer work items than this are in a column: a cap on how many run at once.',
    {columnId: null, max: 3},
  ),

  send: action(
    'send',
    'Send',
    'Tells one of the named agents something about the work item.',
    {agentId: null, text: ''},
  ),
  move: action(
    'move',
    'Move',
    'Moves a work item to a column: this one, the next one waiting in a column, or one by number.',
    {columnId: null, target: 'this', fromColumnId: null, number: null},
  ),
  refuse: action(
    'refuse',
    'Refuse',
    'Stops the move about to happen, saying why. Only after Before item moved.',
    {reason: ''},
    [],
  ),
  clear_session: action(
    'clear_session',
    'Clear session',
    "Ends a named agent's conversation for the work item, or its whole-task one, so the next Send to it starts a new one.",
    {agentId: null},
  ),
};

/** Whether `type` names a node a workflow can have. */
export function isNodeType(type: string): type is NodeType {
  return Object.hasOwn(NODE_TYPES, type);
}

/** The blanks a Send can always fill in, from the work item and its task. */
/**
 * The blocks of context a Send's message can carry, each read as it is when
 * the Send runs: the project's details, its rules, the task, the work item.
 */
export const CONTEXT_BLANKS = ['project', 'rules', 'task', 'item'] as const;

export const ITEM_BLANKS = [
  'item.number',
  'item.title',
  'item.description',
  'item.slug',
  'task.key',
  'task.title',
  'task.type',
  'task.slug',
  'project.key',
  'project.name',
] as const;
