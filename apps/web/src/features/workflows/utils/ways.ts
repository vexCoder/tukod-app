// A node's ways out as it is set (core's portsOf): one, yes and no, or for a
// switch, like Which column?, one for each choice ticked in it and `other`,
// which reads Else.
import type {
  ColumnColor,
  NodeTypeInfo,
  Workflow,
  WorkflowNode,
} from '@/lib/api';
import {infoOf} from './catalog';
import {textsIn} from './summary';

type Set = Pick<WorkflowNode, 'type' | 'config'>;

/** One thing a switch can go out by. */
export interface Choice {
  id: string;
  label: string;
  /** A column's colour. */
  color?: ColumnColor;
}

/** What each switch goes out by, and the setting its ticked ones are in. */
export interface Switch {
  /** What each of its choices is, like a column. */
  noun: string;
  setting: string;
  choices: Choice[];
}

/** What a task, or one of its agents, is doing (core's TASK_STATES). */
const STATUSES: Choice[] = [
  {id: 'working', label: 'Working'},
  {id: 'waiting', label: 'Waiting'},
  {id: 'paused', label: 'Paused'},
  {id: 'idle', label: 'Idle'},
];

/** What the node goes out by if it is a switch: the columns in the board's order, or the statuses. */
export function switchOf(
  {type}: Pick<Set, 'type'>,
  columns: Workflow['columns'],
): Switch | null {
  switch (type) {
    case 'column_is':
      return {
        noun: 'column',
        setting: 'columnIds',
        choices: columns.map(({id, name, color}) => ({id, label: name, color})),
      };
    case 'task_is':
      return {noun: 'status', setting: 'states', choices: STATUSES};
    default:
      return null;
  }
}

/** A way out on the canvas: with a label when it is a row of its own. */
export interface Way {
  id: string;
  label?: string;
  /** For everything else: no, or Else. */
  rest?: boolean;
  /** A column's colour. */
  color?: ColumnColor;
  /** What Else takes, like "Any other column: To do, Review". */
  hint?: string;
}

/** The node's ways out, in order. */
export function waysOf(
  node: Set,
  whole: Workflow,
  types: readonly NodeTypeInfo[],
): Way[] {
  const ports = infoOf(types, node.type)?.ports ?? [];
  const by = switchOf(node, whole.columns);
  if (by) {
    const ticked = textsIn(node.config, by.setting);
    const others = by.choices.filter(c => !ticked.includes(c.id));
    return [
      ...by.choices.filter(c => ticked.includes(c.id)),
      ...ports.map(id => ({
        id,
        label: 'Else',
        rest: true,
        ...(others.length > 0 && {
          hint: `Any other ${by.noun}: ${others.map(c => c.label).join(', ')}`,
        }),
      })),
    ];
  }
  return ports.map(id => {
    if (id === 'out') return {id};
    return id === 'yes' ? {id, label: id} : {id, label: id, rest: true};
  });
}

/** The wires left once a switch is set so: one out by a choice no longer ticked goes. */
export function wiresLeft(node: Set & {id: string}, whole: Workflow) {
  const by = switchOf(node, whole.columns);
  if (!by) return whole.wires;
  const kept = [...textsIn(node.config, by.setting), 'other'];
  return whole.wires.filter(
    w => w.fromNodeId !== node.id || kept.includes(w.fromPort),
  );
}
