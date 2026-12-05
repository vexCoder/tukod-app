import {
  type EdgeProps,
  type InternalNode,
  useInternalNode,
} from '@xyflow/react';
import {firesCurve, NODE, type Rect} from '../../utils/geometry';
import type {FiresEdge as FiresEdgeType, GraphNode} from '../../utils/graph';

/** A node's place and size on the canvas, as React Flow measured it. */
function rectOf(node: InternalNode<GraphNode>): Rect {
  return {
    ...node.internals.positionAbsolute,
    width: node.measured.width ?? NODE.width,
    height: node.measured.height ?? NODE.height,
  };
}

/**
 * The dashed line from a Send to an event its agent's turns fire (handover
 * §6, Wires): loops close through sessions, so no arrow is drawn back.
 */
export function FiresEdge({source, target}: EdgeProps<FiresEdgeType>) {
  const from = useInternalNode<GraphNode>(source);
  const to = useInternalNode<GraphNode>(target);
  if (!from || !to) return null;
  const curve = firesCurve(rectOf(from), rectOf(to));
  return (
    <path
      d={curve.path}
      fill="none"
      strokeWidth={1.5}
      strokeDasharray="3 3"
      data-fires=""
      className="stroke-dash"
    />
  );
}
