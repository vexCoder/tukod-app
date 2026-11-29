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

/**
 * Each built-in action, as the person picks it. Gates say yes or no before a
 * move, so they only go where a move can still be refused.
 */
export const ACTION_TYPES: Array<{
  type: ActionType;
  label: string;
  gate: boolean;
}> = [
  {type: 'create_branch', label: 'Make a branch', gate: false},
  {type: 'create_worktree', label: 'Make a branch in a worktree', gate: false},
  {type: 'merge', label: 'Merge', gate: false},
  {type: 'remove_worktree', label: 'Remove the worktree', gate: false},
  {type: 'remove_branch', label: 'Delete a branch', gate: false},
  {type: 'approve', label: 'Approve', gate: false},
  {type: 'send_prompt', label: 'Tell the agent', gate: false},
  {type: 'run_check', label: 'Gate: run a check', gate: true},
  {
    type: 'no_uncommitted_changes',
    label: 'Gate: nothing uncommitted',
    gate: true,
  },
  {type: 'has_branch', label: 'Gate: has a branch', gate: true},
  {type: 'has_worktree', label: 'Gate: has a worktree', gate: true},
  {type: 'test_cases_passed', label: 'Gate: test cases passed', gate: true},
  {type: 'questions_answered', label: 'Gate: questions answered', gate: true},
];

/** The actions that can go in a list: gates too, or only the rest. */
export function actionTypesFor(gates: boolean): typeof ACTION_TYPES {
  return ACTION_TYPES.filter(a => gates || !a.gate);
}

/** What an action takes besides its type. */
export type ActionField = 'name' | 'from' | 'into' | 'text' | 'command';

/** The fields an action of this type takes, in order. */
export function fieldsOf(type: ActionType): ActionField[] {
  switch (type) {
    case 'create_branch':
    case 'create_worktree':
      return ['name', 'from'];
    case 'merge':
      return ['into'];
    case 'remove_branch':
      return ['name'];
    case 'send_prompt':
      return ['text'];
    case 'run_check':
      return ['command'];
    default:
      return [];
  }
}

/** What text in an action can be filled in with. */
export const FILL_INS = [
  '{project.key}',
  '{project.base}',
  '{task.key}',
  '{task.type}',
  '{task.title}',
  '{task.slug}',
  '{item.number}',
  '{item.title}',
  '{item.slug}',
  '{item.branch}',
  '{counter}',
];

/**
 * The action of this type, from what was typed. Every field it takes needs
 * something in it, but a check's command: with none, it runs nothing.
 */
export function actionOf(
  type: ActionType,
  values: Partial<Record<ActionField, string>> = {},
): WorkflowAction | null {
  const typed = (field: ActionField) => values[field]?.trim() ?? '';
  const missing = fieldsOf(type).some(f => f !== 'command' && !typed(f));
  if (missing) return null;
  switch (type) {
    case 'create_branch':
    case 'create_worktree':
      return {type, name: typed('name'), from: typed('from')};
    case 'merge':
      return {type, into: typed('into')};
    case 'remove_branch':
      return {type, name: typed('name')};
    case 'send_prompt':
      return {type, text: typed('text')};
    case 'run_check':
      return {type, command: typed('command') || null};
    default:
      return {type};
  }
}

/** An action on one line, as the person reads it. */
export function actionText(action: WorkflowAction): string {
  switch (action.type) {
    case 'create_branch':
      return `Make ${action.name} from ${action.from}`;
    case 'create_worktree':
      return `Make ${action.name} from ${action.from}, in a worktree`;
    case 'merge':
      return `Merge into ${action.into}`;
    case 'remove_branch':
      return `Delete ${action.name}`;
    case 'send_prompt':
      return `Tell the agent: ${action.text}`;
    case 'run_check':
      return action.command
        ? `Gate: run \`${action.command}\``
        : 'Gate: run nothing';
    default:
      return ACTION_TYPES.find(a => a.type === action.type)?.label ?? '';
  }
}
