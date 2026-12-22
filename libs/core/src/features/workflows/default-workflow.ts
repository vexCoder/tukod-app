import type {WorkflowShape} from '@tukod/infra-db';

/** The room between nodes on the canvas: one column to the next, one row to the next. */
export const COL = 260;
export const ROW = 140;

type Node = WorkflowShape['nodes'][number];

/** A node at a place on the canvas, counted in columns and rows. */
const node = (
  ref: string,
  kind: Node['kind'],
  type: string,
  config: Record<string, unknown>,
  [column, row]: [column: number, row: number],
): Node => ({ref, kind, type, config, x: COL * column, y: ROW * row});

const moveTo = (columnId: string) => ({
  columnId,
  target: 'this',
  fromColumnId: null,
  number: null,
});

const BUILD: WorkflowShape['agents'][number] = {
  ref: 'build',
  name: 'Build',
  agent: 'claude-code',
  mode: 'auto',
  model: null,
  effort: null,
  instructions:
    "You build the task's work items. Follow the project's rules, about testing too: run what they say to run, and nothing they say not to.",
  autoCompact: null,
};

const DO_ITEM =
  '{project}\n\n{rules}\n\n{task}\n\n{item}\n\nDo W{item.number}, "{item.title}", and nothing else: the other work items get their own turn. Check it the way the project\'s rules say, and mark each of its test cases you checked with set_test_result. End your turn once it is done.';

const HAND_OVER =
  "The person approved {task.key}. Commit its changes and hand them over the way the project's rules say. If they don't say how, commit them on a new branch named {task.type}/{task.slug} and leave it there. The task's folder is deleted once you are done, so nothing may be left only in it.";

const COMMENT =
  '{rules}\n\n{task}\n\nThe person commented on {task.key}: {comment}';

/** What both ready-made workflows do once a task is done, or commented on. */
const handOverAndAnswer = (row: number): Node[] => [
  node('moved-done', 'event', 'task_moved', {}, [0, row]),
  node('into-done', 'condition', 'column_is', {columnId: 'done', which: 'to'}, [
    1,
    row,
  ]),
  node(
    'hand-over',
    'action',
    'send',
    {to: 'agent', agentId: 'build', text: HAND_OVER},
    [2, row],
  ),
  node('commented', 'event', 'comment_added', {}, [0, row + 1]),
  node(
    'pass-comment',
    'action',
    'send',
    {to: 'column', agentId: null, text: COMMENT},
    [1, row + 1],
  ),
];

const HAND_OVER_WIRES: WorkflowShape['wires'] = [
  {from: 'moved-done', port: 'out', to: 'into-done'},
  {from: 'into-done', port: 'true', to: 'hand-over'},
  {from: 'commented', port: 'out', to: 'pass-comment'},
];

/**
 * The workflow new projects start on: To do, In progress, Review, Done. A
 * task moved to In progress has its work items done by Build, one by one,
 * and goes to Review for the person. Moved to Done, Build commits it and
 * hands it over the way the project's rules say. A comment goes to the
 * agent of the column the task is in: Build, in all of them.
 */
export const DEFAULT_WORKFLOW: WorkflowShape = {
  columns: [
    {
      ref: 'todo',
      name: 'To do',
      category: 'unstarted',
      color: 'gray',
      agentId: 'build',
    },
    {
      ref: 'doing',
      name: 'In progress',
      category: 'started',
      color: 'amber',
      agentId: 'build',
    },
    {
      ref: 'review',
      name: 'Review',
      category: 'started',
      color: 'blue',
      agentId: 'build',
    },
    {
      ref: 'done',
      name: 'Done',
      category: 'done',
      color: 'green',
      agentId: 'build',
    },
  ],
  agents: [BUILD],
  nodes: [
    node('moved', 'event', 'task_moved', {}, [0, 0]),
    node(
      'into-doing',
      'condition',
      'column_is',
      {columnId: 'doing', which: 'to'},
      [1, 0],
    ),
    node(
      'do-items',
      'action',
      'do_work_items',
      {agentId: 'build', text: DO_ITEM},
      [2, 0],
    ),
    node('to-review', 'action', 'move', moveTo('review'), [3, 0]),
    ...handOverAndAnswer(1),
  ],
  wires: [
    {from: 'moved', port: 'out', to: 'into-doing'},
    {from: 'into-doing', port: 'true', to: 'do-items'},
    {from: 'do-items', port: 'out', to: 'to-review'},
    ...HAND_OVER_WIRES,
  ],
};

/**
 * The Default with a second agent: once Build has done the work items, the
 * Reviewer checks them before the person does. What it asks to change goes
 * back to Build, and the rest goes on to Review.
 */
export const REVIEW_WORKFLOW: WorkflowShape = {
  columns: [
    ...DEFAULT_WORKFLOW.columns.slice(0, 2),
    {
      ref: 'checking',
      name: 'Agent review',
      category: 'started',
      color: 'purple',
      agentId: 'reviewer',
    },
    ...DEFAULT_WORKFLOW.columns.slice(2),
  ],
  agents: [
    BUILD,
    {
      ref: 'reviewer',
      name: 'Reviewer',
      agent: 'claude-code',
      mode: 'auto',
      model: null,
      effort: null,
      instructions:
        "You review what Build did before the person sees it. You never change code. Follow the project's rules, about testing too.",
      autoCompact: null,
    },
  ],
  nodes: [
    node('moved', 'event', 'task_moved', {}, [0, 0]),
    node(
      'into-doing',
      'condition',
      'column_is',
      {columnId: 'doing', which: 'to'},
      [1, 0],
    ),
    node(
      'do-items',
      'action',
      'do_work_items',
      {agentId: 'build', text: DO_ITEM},
      [2, 0],
    ),
    node('to-checking', 'action', 'move', moveTo('checking'), [3, 0]),
    node('moved-checking', 'event', 'task_moved', {}, [0, 1]),
    node(
      'into-checking',
      'condition',
      'column_is',
      {columnId: 'checking', which: 'to'},
      [1, 1],
    ),
    node(
      'check',
      'action',
      'send',
      {
        to: 'agent',
        agentId: 'reviewer',
        text: "{project}\n\n{rules}\n\n{task}\n\nReview what {task.key} changed in its folder against its goal and work items. For each thing that must change, call request_changes with the work item it is about. Don't change any code. End your turn once you are done.",
      },
      [2, 1],
    ),
    node('checked', 'event', 'session_finished', {agentId: 'reviewer'}, [0, 2]),
    node(
      'in-checking',
      'condition',
      'column_is',
      {columnId: 'checking', which: 'in'},
      [1, 2],
    ),
    node('all-good', 'condition', 'work_items_done', {}, [2, 2]),
    node('to-review', 'action', 'move', moveTo('review'), [3, 2]),
    node('back', 'action', 'move', moveTo('doing'), [3, 3]),
    ...handOverAndAnswer(4),
  ],
  wires: [
    {from: 'moved', port: 'out', to: 'into-doing'},
    {from: 'into-doing', port: 'true', to: 'do-items'},
    {from: 'do-items', port: 'out', to: 'to-checking'},
    {from: 'moved-checking', port: 'out', to: 'into-checking'},
    {from: 'into-checking', port: 'true', to: 'check'},
    {from: 'checked', port: 'out', to: 'in-checking'},
    {from: 'in-checking', port: 'true', to: 'all-good'},
    {from: 'all-good', port: 'true', to: 'to-review'},
    {from: 'all-good', port: 'false', to: 'back'},
    ...HAND_OVER_WIRES,
  ],
};

/** The workflows tukod starts with, in order: new projects get the first. */
export const READY_MADE_WORKFLOWS = [
  {name: 'Default', shape: DEFAULT_WORKFLOW},
  {name: 'Build and review', shape: REVIEW_WORKFLOW},
];
