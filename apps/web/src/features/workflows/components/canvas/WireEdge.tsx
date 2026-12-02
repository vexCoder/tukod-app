import {cn, DURATION, EASE_OUT} from '@tukod/ui';
import type {EdgeProps} from '@xyflow/react';
import {motion, useReducedMotion} from 'motion/react';
import {useState} from 'react';
import {wireCurve} from '../../utils/geometry';
import type {WireEdge as WireEdgeType} from '../../utils/graph';

/**
 * A wire on the canvas (handover §6, Wires): a curve from a way out to a
 * way in, ending in an arrowhead. Dashed-line grey; the accent and 2 wide on
 * a followed item's path, with a soft pulse running along it; the accent
 * when picked. One just made draws itself in from its way out.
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
  const still = useReducedMotion();
  const curve = wireCurve({x: sourceX, y: sourceY}, {x: targetX, y: targetY});
  const lit = data?.lit ?? false;
  const bright = lit || selected;
  return (
    <>
      <motion.path
        d={curve.path}
        fill="none"
        strokeWidth={lit ? 2 : 1.5}
        data-lit={lit ? '' : undefined}
        className={cn(
          bright ? 'stroke-accent' : 'stroke-dash',
          'transition-[stroke] duration-120',
        )}
        initial={fresh ? {pathLength: 0} : false}
        animate={{pathLength: 1}}
        transition={{duration: DURATION.fast, ease: EASE_OUT}}
      />
      <path
        d={curve.arrow}
        className={cn(
          bright ? 'fill-accent' : 'fill-dash',
          'transition-[fill] duration-120',
        )}
      />
      {lit && !still && (
        <circle r={2} className="fill-accent opacity-80">
          <animateMotion dur="2s" repeatCount="indefinite" path={curve.path} />
        </circle>
      )}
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
