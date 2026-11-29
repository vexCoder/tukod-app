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
  {type: 'approve', label: 'Approve', gate: false},
  {type: 'send_prompt', label: 'Tell the agent', gate: false},
  {type: 'run_check', label: 'Gate: run a check', gate: true},
  {type: 'test_cases_passed', label: 'Gate: test cases passed', gate: true},
  {type: 'questions_answered', label: 'Gate: questions answered', gate: true},
];

/** The actions that can go in a list: gates too, or only the rest. */
export function actionTypesFor(gates: boolean): typeof ACTION_TYPES {
  return ACTION_TYPES.filter(a => gates || !a.gate);
}

/** What an action takes besides its type. */
export type ActionField = 'text' | 'command';

/** The fields an action of this type takes, in order. */
export function fieldsOf(type: ActionType): ActionField[] {
  switch (type) {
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

export type ColumnSession = Column['session'];

/** Which session a column's agent works in, as the person picks it. */
export const COLUMN_SESSIONS: Array<{value: ColumnSession; label: string}> = [
  {value: 'item', label: "The work item's own"},
  {value: 'column', label: 'One this column keeps for the work item'},
  {value: 'each_time', label: 'A new one each time it comes in'},
];

export type ColumnColor = Column['color'];

/** The colours a column can be, as the person picks them, and how each shows. */
export const COLUMN_COLORS: Array<{
  value: ColumnColor;
  label: string;
  hex: string;
}> = [
  {value: 'gray', label: 'Gray', hex: '#6b7280'},
  {value: 'red', label: 'Red', hex: '#ef4444'},
  {value: 'orange', label: 'Orange', hex: '#f97316'},
  {value: 'amber', label: 'Amber', hex: '#f59e0b'},
  {value: 'green', label: 'Green', hex: '#22c55e'},
  {value: 'teal', label: 'Teal', hex: '#14b8a6'},
  {value: 'blue', label: 'Blue', hex: '#3b82f6'},
  {value: 'indigo', label: 'Indigo', hex: '#6366f1'},
  {value: 'purple', label: 'Purple', hex: '#a855f7'},
  {value: 'pink', label: 'Pink', hex: '#ec4899'},
];

/** How a column's colour shows. */
export function hexOf(color: ColumnColor): string {
  return COLUMN_COLORS.find(c => c.value === color)?.hex ?? '#6b7280';
}
