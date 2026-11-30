import {cn, ColumnCard} from '@tukod/ui';
import {Handle, Position, type NodeProps} from '@xyflow/react';
import type {CSSProperties} from 'react';
import type {ColumnNode as ColumnNodeType} from '../utils/canvas';

/** What a handle's square says it is for, while hovered. */
export const HANDLE_TITLE = 'Drag to another column to add a transition';

// React Flow draws handles with its own layer, which beats the theme's
// classes, so their look is set inline.
const HANDLE: CSSProperties = {
  width: 6,
  height: 6,
  minWidth: 6,
  minHeight: 6,
  border: 0,
  borderRadius: 0,
  background: 'var(--color-dash)',
};

/** The whole card takes a transition dropped on it, but only while one is being drawn. */
const DROP: CSSProperties = {
  inset: 0,
  left: 0,
  top: 0,
  width: '100%',
  height: '100%',
  transform: 'none',
  border: 0,
  borderRadius: 0,
  background: 'transparent',
};

/** A column on the canvas: its card, with a handle each side to draw a transition from. */
export function ColumnNode({
  data: {column},
  selected,
  dragging,
}: NodeProps<ColumnNodeType>) {
  return (
    <ColumnCard
      name={column.name}
      color={column.color}
      worker={column.kind === 'agent' ? 'agent' : 'you'}
      picked={selected}
      // Picking fades the accent edge in; dragging lifts it with a shadow.
      className={cn(
        'transition-[border-color,box-shadow]',
        dragging && 'shadow-dialog',
      )}
    >
      <Handle
        type="source"
        id="left"
        position={Position.Left}
        title={HANDLE_TITLE}
        style={HANDLE}
      />
      <Handle
        type="source"
        id="right"
        position={Position.Right}
        title={HANDLE_TITLE}
        style={HANDLE}
      />
      <Handle
        type="target"
        id="in"
        position={Position.Top}
        isConnectableStart={false}
        style={DROP}
      />
    </ColumnCard>
  );
}
