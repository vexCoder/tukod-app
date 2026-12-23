import type {WorkflowShape} from '@tukod/infra-db';
import {DEFAULT_WORKFLOW, NEW_AGENT_INSTRUCTIONS} from '../src/index';

const [TODO, DOING, REVIEW, DONE] = DEFAULT_WORKFLOW.columns as [
  WorkflowShape['columns'][number],
  WorkflowShape['columns'][number],
  WorkflowShape['columns'][number],
  WorkflowShape['columns'][number],
];
const [BUILD] = DEFAULT_WORKFLOW.agents as [WorkflowShape['agents'][number]];

const node = (
  ref: string,
  kind: WorkflowShape['nodes'][number]['kind'],
  type: string,
  config: Record<string, unknown> = {},
) => ({ref, kind, type, config, x: 0, y: 0});

const moveTo = (columnId: string) => ({columnId, target: 'this'});

/**
 * Two agents that work on a task in turns: Build does its work items in In
 * progress, the Reviewer checks them in Agent review, and what it asks to
 * change goes back to Build.
 */
export const REVIEW_WORKFLOW: WorkflowShape = {
  columns: [
    TODO,
    DOING,
    {
      ref: 'checking',
      name: 'Agent review',
      category: 'started',
      color: 'purple',
    },
    REVIEW,
    DONE,
  ],
  agents: [
    BUILD,
    {
      ...BUILD,
      ref: 'reviewer',
      name: 'Reviewer',
      instructions: `${NEW_AGENT_INSTRUCTIONS}\n\nYou review what Build did.`,
    },
  ],
  nodes: [
    node('moved', 'event', 'task_moved'),
    node('into', 'condition', 'column_is', {
      columnIds: ['doing', 'checking'],
      which: 'to',
    }),
    node('do-items', 'action', 'send', {
      agentId: 'build',
      text: 'Do the work items of {task.key}.',
    }),
    node('check', 'action', 'send', {
      agentId: 'reviewer',
      text: 'Review what {task.key} changed.',
    }),
    node('finished', 'event', 'session_finished', {agentId: null}),
    node('through', 'condition', 'task_is', {states: ['idle']}),
    node('where', 'condition', 'column_is', {
      columnIds: ['doing', 'checking'],
      which: 'in',
    }),
    node('all-built', 'condition', 'work_items_done'),
    node('to-check', 'action', 'move', moveTo('checking')),
    node('all-good', 'condition', 'work_items_done'),
    node('to-review', 'action', 'move', moveTo('review')),
    node('back', 'action', 'move', moveTo('doing')),
  ],
  wires: [
    {from: 'moved', port: 'out', to: 'into'},
    {from: 'into', port: 'doing', to: 'do-items'},
    {from: 'into', port: 'checking', to: 'check'},
    {from: 'finished', port: 'out', to: 'through'},
    {from: 'through', port: 'idle', to: 'where'},
    {from: 'where', port: 'doing', to: 'all-built'},
    {from: 'all-built', port: 'yes', to: 'to-check'},
    {from: 'where', port: 'checking', to: 'all-good'},
    {from: 'all-good', port: 'yes', to: 'to-review'},
    {from: 'all-good', port: 'no', to: 'back'},
  ],
};
