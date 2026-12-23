import {cn, DURATION, EASE_OUT} from '@tukod/ui';
import type {EdgeProps} from '@xyflow/react';
import {motion} from 'motion/react';
import {useState} from 'react';
import {wireCurve} from '../../utils/geometry';
import type {WireEdge as WireEdgeType} from '../../utils/graph';

/**
 * A wire on the canvas (handover §6, Wires): a curve from a way out to a
 * way in, ending in an arrowhead. Dashed-line grey; the accent when picked;
 * red when it can't work.
 * One just made draws itself in from its way out.
 */
export function WireEdge({
  sourceX,
  sourceY,
  targetX,
  targetY,
  data,
  selected,
}: EdgeProps<WireEdgeType>) {
  // Only one made while the canvas is open draws itself in, once.
  const [fresh] = useState(data?.fresh === true);
  const curve = wireCurve({x: sourceX, y: sourceY}, {x: targetX, y: targetY});
  const rest = data?.wrong ? 'stroke-failed' : 'stroke-dash';
  const restFill = data?.wrong ? 'fill-failed' : 'fill-dash';
  return (
    <>
      <motion.path
        d={curve.path}
        fill="none"
        strokeWidth={1.5}
        className={cn(
          selected ? 'stroke-accent-ink' : rest,
          'transition-[stroke] duration-120',
        )}
        initial={fresh ? {pathLength: 0} : false}
        animate={{pathLength: 1}}
        transition={{duration: DURATION.fast, ease: EASE_OUT}}
      />
      <path
        d={curve.arrow}
        className={cn(
          selected ? 'fill-accent' : restFill,
          'transition-[fill] duration-120',
        )}
      />
      {/* What a click lands on, wider than the line. */}
      <path
        d={curve.path}
        fill="none"
        strokeOpacity={0}
        strokeWidth={16}
        className="react-flow__edge-interaction stroke-dash"
      />
    </>
  );
}
