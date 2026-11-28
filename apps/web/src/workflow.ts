// The workflow canvas's model: a saved workflow's columns are nodes, and its
// transitions are edges. What is drawn is saved as it changes.
import {MarkerType, type Edge, type Node} from '@xyflow/react';
import type {Column, Transition, WorkflowAction} from './api';

export type ColumnNode = Node<{column: Column}, 'column'>;
export type TransitionEdge = Edge<{transition: Transition}>;

/** How far right of the rightmost column a new one goes. */
const GAP = 280;

/** The workflow's columns where they were left on the canvas. */
export function nodesFrom(columns: Column[]): ColumnNode[] {
  return columns.map(column => ({
    id: column.id,
    type: 'column',
    position: {x: column.x, y: column.y},
    data: {column},
  }));
}

/** The handle a column's way back goes out of and comes into, below it. */
export const BACK = 'back';

/**
 * The workflow's transitions as arrows, named on the line. Ones that aren't
 * the person's to take move, so they stand out. When two columns have one
 * each way, the later goes below them, so the two don't lie on one line.
 */
export function edgesFrom(transitions: Transition[]): TransitionEdge[] {
  return transitions.map((transition, at) => {
    const back = transitions
      .slice(0, at)
      .some(
        t =>
          t.fromColumnId === transition.toColumnId &&
          t.toColumnId === transition.fromColumnId,
      );
    return {
      id: transition.id,
      source: transition.fromColumnId,
      target: transition.toColumnId,
      ...(back && {sourceHandle: BACK, targetHandle: BACK}),
      label: transition.name,
      markerEnd: {type: MarkerType.ArrowClosed},
      animated: transition.trigger !== 'manual',
      data: {transition},
    };
  });
}

/** Where a new column goes: right of the rightmost one, at the top. */
export function nextSpot(columns: Column[]): {x: number; y: number} {
  if (columns.length === 0) return {x: 0, y: 0};
  return {x: Math.max(...columns.map(c => c.x)) + GAP, y: 0};
}

/**
 * Whether a transition can go from one column to another: not back into the
 * one it leaves, and not where one already goes that way.
 */
export function canConnect(
  transitions: Transition[],
  from: string,
  to: string,
): boolean {
  if (from === to) return false;
  return !transitions.some(t => t.fromColumnId === from && t.toColumnId === to);
}

export type ActionType = WorkflowAction['type'];

/** Each built-in action, as the person picks it. */
export const ACTION_TYPES: Array<[ActionType, string]> = [
  ['create_worktree', 'Create a worktree'],
  ['commit', 'Commit'],
  ['merge', 'Merge into the task'],
  ['remove_worktree', 'Remove the worktree'],
  ['run_check', 'Run a check'],
  ['approve', 'Approve'],
  ['send_prompt', 'Tell the agent'],
  ['ask_question', 'Ask the person'],
];

/** What an action needs besides its type, if anything. */
export function valueOf(type: ActionType): 'scope' | 'command' | 'text' | null {
  if (type === 'create_worktree') return 'scope';
  if (type === 'run_check') return 'command';
  if (type === 'send_prompt' || type === 'ask_question') return 'text';
  return null;
}

/**
 * The action of this type, from what was typed. A blank command is the
 * project's tests; a prompt or question needs its text, so a blank one is
 * none.
 */
export function actionOf(
  type: ActionType,
  value: string,
): WorkflowAction | null {
  const typed = value.trim();
  switch (type) {
    case 'create_worktree':
      return {type, scope: typed === 'task' ? 'task' : 'work_item'};
    case 'run_check':
      return {type, command: typed || null};
    case 'send_prompt':
    case 'ask_question':
      return typed ? {type, text: typed} : null;
    default:
      return {type};
  }
}

/** An action on one line, as the person reads it. */
export function actionText(action: WorkflowAction): string {
  switch (action.type) {
    case 'create_worktree':
      return action.scope === 'task'
        ? "Create the task's worktree"
        : "Create the work item's worktree";
    case 'run_check':
      return action.command
        ? `Run the check \`${action.command}\``
        : "Run the project's tests";
    case 'send_prompt':
      return `Tell the agent: ${action.text}`;
    case 'ask_question':
      return `Ask the person: ${action.text}`;
    default:
      return ACTION_TYPES.find(([type]) => type === action.type)?.[1] ?? '';
  }
}
