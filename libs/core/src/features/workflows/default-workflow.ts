import type {WorkflowShape} from '@tukod/infra-db';
import {NEW_AGENT_INSTRUCTIONS} from './node-types';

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
  instructions: `${NEW_AGENT_INSTRUCTIONS}\n\nYou do the task's work items. Check each one the way the project's rules say, and mark the test cases you checked.`,
  autoCompact: null,
};

const DO_ITEMS = 'Do the work items of {task.key}.';

const CARRY_ON = 'Carry on with the rest of the work items.';

const HAND_OVER =
  "The person approved {task.key}. Commit its changes and hand them over the way the project's rules say. If they don't say how, commit them on a new branch named {task.type}/{task.slug} and leave it there. The task's folder is deleted once you are done, so nothing may be left only in it.";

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

/**
 * The workflow new projects start on: To do, In progress, Review, Done. A
 * task moved to In progress has its work items done by Build, and goes to
 * Review for the person once all are. One with work left can't go past In
 * progress. Moved to Done, Build commits it and hands it over the way the
 * project's rules say. While Build is paused or waits on the person, nothing
 * goes on by itself.
 */
export const DEFAULT_WORKFLOW: WorkflowShape = {
  columns: [TODO, DOING, REVIEWING, DONE],
  agents: [BUILD],
  nodes: [
    // What coming into a column has Build do.
    node('moved', 'event', 'task_moved', {}, [0, 0]),
    node(
      'into',
      'condition',
      'column_is',
      {columnIds: ['doing', 'done'], which: 'to'},
      [1, 0],
    ),
    node(
      'do-items',
      'action',
      'send',
      {agentId: 'build', text: DO_ITEMS},
      [2, 0],
    ),
    node(
      'hand-over',
      'action',
      'send',
      {agentId: 'build', text: HAND_OVER},
      [2, 1],
    ),
    // Once it is through: on to Review, or on with the rest.
    node('built', 'event', 'session_finished', {agentId: 'build'}, [0, 2]),
    node('through', 'condition', 'task_is', {states: ['idle']}, [1, 2]),
    node(
      'where',
      'condition',
      'column_is',
      {columnIds: ['doing'], which: 'in'},
      [2, 2],
    ),
    node('all-built', 'condition', 'work_items_done', {}, [3, 2]),
    node('built-on', 'action', 'move', moveTo('review'), [4, 2]),
    node(
      'carry-on',
      'action',
      'send',
      {agentId: 'build', text: CARRY_ON},
      [4, 3],
    ),
    // One with work left can't go past In progress.
    node('moving', 'event', 'before_task_moved', {}, [0, 4]),
    node(
      'past-doing',
      'condition',
      'column_is',
      {columnIds: ['review', 'done'], which: 'to'},
      [1, 4],
    ),
    node('nothing-left', 'condition', 'work_items_done', {}, [2, 4]),
    node('block', 'action', 'refuse', {reason: 'Finish first: {left}'}, [3, 4]),
  ],
  wires: [
    {from: 'moved', port: 'out', to: 'into'},
    {from: 'into', port: 'doing', to: 'do-items'},
    {from: 'into', port: 'done', to: 'hand-over'},
    {from: 'built', port: 'out', to: 'through'},
    {from: 'through', port: 'idle', to: 'where'},
    {from: 'where', port: 'doing', to: 'all-built'},
    {from: 'all-built', port: 'yes', to: 'built-on'},
    {from: 'all-built', port: 'no', to: 'carry-on'},
    {from: 'moving', port: 'out', to: 'past-doing'},
    {from: 'past-doing', port: 'review', to: 'nothing-left'},
    {from: 'past-doing', port: 'done', to: 'nothing-left'},
    {from: 'nothing-left', port: 'no', to: 'block'},
  ],
};

/** The workflows tukod starts with, in order: new projects get the first. */
export const READY_MADE_WORKFLOWS = [
  {name: 'Default', shape: DEFAULT_WORKFLOW},
];
