import {cn} from '@tukod/ui';
import {
  EdgeLabelRenderer,
  type EdgeProps,
  type InternalNode,
  useInternalNode,
} from '@xyflow/react';
import {firesCurve, NODE, type Rect} from '../../utils/geometry';
import type {
  FiresEdge as FiresEdgeType,
  FiresTone,
  GraphNode,
} from '../../utils/graph';

/** A node's place and size on the canvas, as React Flow measured it. */
function rectOf(node: InternalNode<GraphNode>): Rect {
  return {
    ...node.internals.positionAbsolute,
    width: node.measured.width ?? NODE.width,
    height: node.measured.height ?? NODE.height,
  };
}

// Whole class names, so Tailwind finds them.
const STROKE: Record<FiresTone, string> = {
  quiet: 'stroke-dash',
  lit: 'stroke-muted',
  limit: 'stroke-needs-you',
};
const LABEL: Record<FiresTone, string> = {
  quiet: 'text-faint',
  lit: 'text-muted',
  limit: 'text-needs-you',
};

/**
 * The dashed line from a Send to an event its agent's turns fire (handover
 * §6, Wires): loops close through sessions, so no arrow is drawn back. Muted
 * on a followed path; orange, and labelled, for a loop at its limit.
 */
export function FiresEdge({source, target, data}: EdgeProps<FiresEdgeType>) {
  const from = useInternalNode<GraphNode>(source);
  const to = useInternalNode<GraphNode>(target);
  if (!from || !to || !data) return null;
  const curve = firesCurve(rectOf(from), rectOf(to));
  return (
    <>
      <path
        d={curve.path}
        fill="none"
        strokeWidth={1.5}
        strokeDasharray="3 3"
        data-fires={data.tone}
        className={cn(STROKE[data.tone], 'transition-[stroke] duration-180')}
      />
      {data.label && (
        <EdgeLabelRenderer>
          <span
            className={cn(
              'absolute bg-app px-6 py-1 text-caption whitespace-nowrap',
              LABEL[data.tone],
            )}
            style={{
              transform: `translate(-50%, -50%) translate(${curve.middle.x}px, ${curve.middle.y}px)`,
            }}
          >
            {data.label}
          </span>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
