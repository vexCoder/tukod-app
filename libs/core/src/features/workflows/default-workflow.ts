import type {WorkflowShape} from '@tukod/infra-db';
import {NEW_AGENT_INSTRUCTIONS} from './node-types';

/** The room between nodes on the canvas: one column to the next, one row to the next. */
export const COL = 260;
export const ROW = 140;

type Node = WorkflowShape['nodes'][number];
type Wires = WorkflowShape['wires'];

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
  instructions: `${NEW_AGENT_INSTRUCTIONS}\n\nYou do the task's work items. Check each one the way the project's rules say, and mark the test cases you checked.`,
  autoCompact: null,
};

const DO_ITEMS = 'Do the work items of {task.key}.';

const CARRY_ON = 'Carry on with the rest of the work items.';

const REVIEW =
  "Review what {task.key} changed in its folder against its goal and work items. For each thing that must change, call request_changes with the work item it is about. Don't change any code.";

const HAND_OVER =
  "The person approved {task.key}. Commit its changes and hand them over the way the project's rules say. If they don't say how, commit them on a new branch named {task.type}/{task.slug} and leave it there. The task's folder is deleted once you are done, so nothing may be left only in it.";

/** In progress has Build do the work items, going on until all are done. */
const build = (next: string): {nodes: Node[]; wires: Wires} => ({
  nodes: [
    node('moved', 'event', 'task_moved', {}, [0, 0]),
    node(
      'into-doing',
      'condition',
      'column_is',
      {columnIds: ['doing'], which: 'to'},
      [1, 0],
    ),
    node(
      'do-items',
      'action',
      'send',
      {agentId: 'build', text: DO_ITEMS},
      [2, 0],
    ),
    node('built', 'event', 'session_finished', {agentId: 'build'}, [0, 1]),
    node(
      'in-doing',
      'condition',
      'column_is',
      {columnIds: ['doing'], which: 'in'},
      [1, 1],
    ),
    node('all-built', 'condition', 'work_items_done', {}, [2, 1]),
    node('built-on', 'action', 'move', moveTo(next), [3, 1]),
    node(
      'carry-on',
      'action',
      'send',
      {agentId: 'build', text: CARRY_ON},
      [3, 2],
    ),
  ],
  wires: [
    {from: 'moved', port: 'out', to: 'into-doing'},
    {from: 'into-doing', port: 'yes', to: 'do-items'},
    {from: 'built', port: 'out', to: 'in-doing'},
    {from: 'in-doing', port: 'yes', to: 'all-built'},
    {from: 'all-built', port: 'yes', to: 'built-on'},
    {from: 'all-built', port: 'no', to: 'carry-on'},
  ],
});

/** A task with work left can't go to these columns; in Done, it's handed over. */
const finish = (
  row: number,
  finished: string[],
): {nodes: Node[]; wires: Wires} => ({
  nodes: [
    node('moving', 'event', 'before_task_moved', {}, [0, row]),
    node(
      'into-finished',
      'condition',
      'column_is',
      {columnIds: finished, which: 'to'},
      [1, row],
    ),
    node('nothing-left', 'condition', 'work_items_done', {}, [2, row]),
    node('block', 'action', 'refuse', {reason: 'Finish first: {left}'}, [
      3,
      row,
    ]),
    node('moved-done', 'event', 'task_moved', {}, [0, row + 1]),
    node(
      'into-done',
      'condition',
      'column_is',
      {columnIds: ['done'], which: 'to'},
      [1, row + 1],
    ),
    node('hand-over', 'action', 'send', {agentId: 'build', text: HAND_OVER}, [
      2,
      row + 1,
    ]),
  ],
  wires: [
    {from: 'moving', port: 'out', to: 'into-finished'},
    {from: 'into-finished', port: 'yes', to: 'nothing-left'},
    {from: 'nothing-left', port: 'no', to: 'block'},
    {from: 'moved-done', port: 'out', to: 'into-done'},
    {from: 'into-done', port: 'yes', to: 'hand-over'},
  ],
});

const TODO = {
  ref: 'todo',
  name: 'To do',
  category: 'unstarted',
  color: 'gray',
} as const;
const DOING = {
  ref: 'doing',
  name: 'In progress',
  category: 'started',
  color: 'amber',
} as const;
const CHECKING = {
  ref: 'checking',
  name: 'Agent review',
  category: 'started',
  color: 'purple',
} as const;
const REVIEWING = {
  ref: 'review',
  name: 'Review',
  category: 'started',
  color: 'blue',
} as const;
const DONE = {
  ref: 'done',
  name: 'Done',
  category: 'done',
  color: 'green',
} as const;

const DEFAULT_PARTS = [build('review'), finish(3, ['review', 'done'])];

/**
 * The workflow new projects start on: To do, In progress, Review, Done. A
 * task moved to In progress has its work items done by Build, and goes to
 * Review for the person once all are. One with work left can't go past In
 * progress. Moved to Done, Build commits it and hands it over the way the
 * project's rules say.
 */
export const DEFAULT_WORKFLOW: WorkflowShape = {
  columns: [TODO, DOING, REVIEWING, DONE],
  agents: [BUILD],
  nodes: DEFAULT_PARTS.flatMap(part => part.nodes),
  wires: DEFAULT_PARTS.flatMap(part => part.wires),
};

const REVIEW_PARTS = [
  build('checking'),
  {
    nodes: [
      node('moved-checking', 'event', 'task_moved', {}, [0, 3]),
      node(
        'into-checking',
        'condition',
        'column_is',
        {columnIds: ['checking'], which: 'to'},
        [1, 3],
      ),
      node(
        'check',
        'action',
        'send',
        {agentId: 'reviewer', text: REVIEW},
        [2, 3],
      ),
      node(
        'checked',
        'event',
        'session_finished',
        {agentId: 'reviewer'},
        [0, 4],
      ),
      node(
        'in-checking',
        'condition',
        'column_is',
        {columnIds: ['checking'], which: 'in'},
        [1, 4],
      ),
      node('all-good', 'condition', 'work_items_done', {}, [2, 4]),
      node('to-review', 'action', 'move', moveTo('review'), [3, 4]),
      node('back', 'action', 'move', moveTo('doing'), [3, 5]),
    ],
    wires: [
      {from: 'moved-checking', port: 'out', to: 'into-checking'},
      {from: 'into-checking', port: 'yes', to: 'check'},
      {from: 'checked', port: 'out', to: 'in-checking'},
      {from: 'in-checking', port: 'yes', to: 'all-good'},
      {from: 'all-good', port: 'yes', to: 'to-review'},
      {from: 'all-good', port: 'no', to: 'back'},
    ] satisfies Wires,
  },
  finish(6, ['checking', 'review', 'done']),
];

/**
 * The Default with a second agent: once Build has done the work items, the
 * Reviewer checks them before the person does. What it asks to change goes
 * back to Build, and the rest goes on to Review.
 */
export const REVIEW_WORKFLOW: WorkflowShape = {
  columns: [TODO, DOING, CHECKING, REVIEWING, DONE],
  agents: [
    BUILD,
    {
      ...BUILD,
      ref: 'reviewer',
      name: 'Reviewer',
      instructions: `${NEW_AGENT_INSTRUCTIONS}\n\nYou review what Build did before the person sees it. You never change code.`,
    },
  ],
  nodes: REVIEW_PARTS.flatMap(part => part.nodes),
  wires: REVIEW_PARTS.flatMap(part => part.wires),
};

/** The workflows tukod starts with, in order: new projects get the first. */
export const READY_MADE_WORKFLOWS = [
  {name: 'Default', shape: DEFAULT_WORKFLOW},
  {name: 'Build and review', shape: REVIEW_WORKFLOW},
];
