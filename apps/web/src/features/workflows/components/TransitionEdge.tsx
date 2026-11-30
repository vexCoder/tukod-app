import {cn, DURATION, EASE_OUT, Icon} from '@tukod/ui';
import {
  EdgeLabelRenderer,
  useInternalNode,
  type EdgeProps,
  type InternalNode,
} from '@xyflow/react';
import {
  Bot,
  Check,
  Hand,
  type LucideIcon,
  MessageSquare,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import {motion} from 'motion/react';
import {useState} from 'react';
import type {Transition} from '@/lib/api';
import {marksOf, type TransitionMark} from '../utils/actions';
import {
  curveBetween,
  type ColumnNode,
  type Rect,
  type TransitionEdge as TransitionEdgeType,
} from '../utils/canvas';
import {useCanvas} from './canvas-context';

/** Who moves a work item along a transition, as its icon. */
export const TRIGGER_ICONS: Record<Transition['trigger'], LucideIcon> = {
  manual: Hand,
  agent_finished: Bot,
  auto: Zap,
};

const MARK_ICONS: Record<TransitionMark['kind'], LucideIcon> = {
  checks: ShieldCheck,
  approves: Check,
  asks: MessageSquare,
};

/** A card's place and size on the canvas, as React Flow measured it. */
function rectOf(node: InternalNode<ColumnNode>): Rect {
  return {
    ...node.internals.positionAbsolute,
    width: node.measured.width ?? 150,
    height: node.measured.height ?? 44,
  };
}

/**
 * A transition on the canvas: a curve from the column it leaves to the one it
 * leads to, and its pill on the curve's middle. A new one draws itself in
 * along its curve; the picked one takes the accent.
 */
export function TransitionEdge({
  source,
  target,
  data,
  selected,
}: EdgeProps<TransitionEdgeType>) {
  const from = useInternalNode<ColumnNode>(source);
  const to = useInternalNode<ColumnNode>(target);
  const {pick} = useCanvas();
  // Only one made while the canvas is open draws itself in, once.
  const [fresh] = useState(data?.fresh ?? false);
  if (!from || !to || !data) return null;
  const curve = curveBetween(rectOf(from), rectOf(to));
  const {transition} = data;
  const stroke = selected ? 'stroke-accent' : 'stroke-dash';
  const draw = {duration: DURATION.slow, ease: EASE_OUT};
  const after = {duration: DURATION.fast, delay: fresh ? DURATION.slow : 0};
  return (
    <>
      <motion.path
        d={curve.path}
        fill="none"
        strokeWidth={1.5}
        className={cn(stroke, 'transition-[stroke] duration-120')}
        initial={fresh ? {pathLength: 0} : false}
        animate={{pathLength: 1}}
        transition={draw}
      />
      <motion.path
        d={curve.arrow}
        className={cn(
          selected ? 'fill-accent' : 'fill-dash',
          'transition-[fill] duration-120',
        )}
        initial={fresh ? {opacity: 0} : false}
        animate={{opacity: 1}}
        transition={after}
      />
      {/* What a click lands on, wider than the line. */}
      <path
        d={curve.path}
        fill="none"
        strokeOpacity={0}
        strokeWidth={20}
        className="react-flow__edge-interaction stroke-dash"
      />
      <EdgeLabelRenderer>
        <motion.div
          className="nodrag nopan absolute"
          style={{
            transform: `translate(-50%, -50%) translate(${curve.middle.x}px, ${curve.middle.y}px)`,
            pointerEvents: 'all',
          }}
          initial={fresh ? {opacity: 0} : false}
          animate={{opacity: 1}}
          transition={after}
        >
          <TransitionPill
            transition={transition}
            picked={Boolean(selected)}
            onPick={() => pick({kind: 'transition', id: transition.id})}
          />
        </motion.div>
      </EdgeLabelRenderer>
    </>
  );
}

/** A transition's name on its curve: who moves it, then its checks, the approval it gives, or what it asks. */
function TransitionPill({
  transition,
  picked,
  onPick,
}: {
  transition: Transition;
  picked: boolean;
  onPick: () => void;
}) {
  const marks = marksOf(transition);
  return (
    <button
      type="button"
      // Its name, then its marks: `Finish, 1 check`.
      aria-label={[transition.name, ...marks.map(m => m.text)].join(', ')}
      aria-pressed={picked}
      onClick={onPick}
      className={cn(
        'flex cursor-default items-center gap-6 border bg-band px-8 py-4 text-small whitespace-nowrap outline-none',
        'transition-colors duration-120 focus-visible:outline-1 focus-visible:outline-accent',
        picked
          ? 'border-accent text-fg'
          : 'border-edge text-fg-soft hover:border-strong',
      )}
    >
      <Icon
        icon={TRIGGER_ICONS[transition.trigger]}
        size={12}
        className="text-muted"
      />
      {transition.name}
      {marks.map(mark => (
        <span
          key={mark.kind}
          className={cn(
            'flex items-center gap-6 text-caption',
            picked ? 'text-muted' : 'text-faint',
          )}
        >
          <Icon icon={MARK_ICONS[mark.kind]} size={12} className="text-muted" />
          {mark.text}
        </span>
      ))}
    </button>
  );
}
