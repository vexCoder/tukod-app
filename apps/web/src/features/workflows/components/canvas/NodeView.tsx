import {GraphNode as GraphNodePanel, NodeCode} from '@tukod/ui';
import {Handle, type NodeProps, Position} from '@xyflow/react';
import type {CSSProperties} from 'react';
import type {GraphNode} from '../../utils/graph';
import {iconOf} from '../../utils/catalog';

// React Flow draws handles in its own layer, which beats the theme's
// classes, so their look is set inline: each fills the port the node draws.
const PORT: CSSProperties = {
  position: 'absolute',
  inset: 0,
  top: 0,
  left: 0,
  width: '100%',
  height: '100%',
  minWidth: 0,
  minHeight: 0,
  transform: 'none',
  border: 0,
  borderRadius: 0,
  background: 'transparent',
};

/** The whole node takes a wire let go on it, but only while one is drawn. */
const DROP: CSSProperties = {...PORT, zIndex: 1};

/** What a port's square says it is for, while hovered. */
export const WAY_OUT_TITLE = 'Drag onto another node to wire it';

/**
 * A node on the canvas: its panel, with a handle in each port, and the
 * whole of it taking a wire let go on it. Every node takes one, an event
 * too, so the API can say why it refuses.
 */
export function NodeView({data, selected}: NodeProps<GraphNode>) {
  const out = (id: 'out' | 'true' | 'false') => (
    <Handle
      type="source"
      id={id}
      position={Position.Right}
      title={WAY_OUT_TITLE}
      style={PORT}
    />
  );
  return (
    <GraphNodePanel
      kind={data.kind}
      icon={iconOf(data.node.type, data.kind)}
      name={data.name}
      locked={data.locked}
      ways={data.ways}
      input={data.kind !== 'event'}
      selected={selected}
      {...(data.mark && {mark: data.mark})}
      {...(data.tag && {tag: data.tag})}
      faded={data.faded}
      ports={{
        in: (
          <Handle
            type="target"
            id="in"
            position={Position.Left}
            isConnectableStart={false}
            style={PORT}
          />
        ),
        out: out('out'),
        true: out('true'),
        false: out('false'),
      }}
      overlay={
        <Handle
          type="target"
          id="drop"
          position={Position.Top}
          isConnectableStart={false}
          style={DROP}
        />
      }
      className="transition-[border-color,opacity,box-shadow] in-[.dragging]:shadow-[0_14px_28px_#000000cc]"
    >
      {data.line.map((part, at) =>
        'code' in part ? (
          <NodeCode key={at}>{part.code}</NodeCode>
        ) : (
          <span key={at}>{part.text}</span>
        ),
      )}
    </GraphNodePanel>
  );
}
