import {Lock, type LucideIcon} from 'lucide-react';
import type {ReactNode} from 'react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';
import {type ColumnColor, ColumnMark} from '../marks/ColumnMark';
import {KIND_FILL, KIND_TEXT, type NodeKind} from './kinds';

/** A node's way out: a row of its own when it has a label, like `yes` or `Review`. */
export interface NodeWay {
  id: string;
  /** Without one it is the node's only way out, level with its name. */
  label?: string;
  /** The way for everything else, like `no` or `Else`: fainter. */
  rest?: boolean;
  /** A column's colour, as a square before its name. */
  color?: ColumnColor;
  /** Said while its label is hovered, like what `Else` takes. */
  hint?: string;
}

/**
 * What a node shows about itself beyond being picked: on a followed item's
 * path, where that item is now, stopped by the loop limit, or at fault.
 */
export type NodeMark = 'path' | 'here' | 'stopped' | 'problem' | 'warning';

/** How a tag over a node reads: in the colour of its state. */
export type NodeTagTone = 'working' | 'needs-you' | 'failed';

export interface NodeTagProps {
  icon: LucideIcon;
  text: string;
  tone: NodeTagTone;
  /** Its icon turns, as a loader does while an agent works. */
  spin?: boolean;
}

export interface GraphNodeProps {
  kind: NodeKind;
  icon: LucideIcon;
  /** Its name, like `Column is`. */
  name: string;
  /**
   * Read out for it, like `Column is: moved to In progress`. Without one,
   * what draws it names it.
   */
  label?: string;
  /** Always on the canvas, like Start and End: a lock at its right. */
  locked?: boolean;
  /** Its line of what it does, cut short after two; `NodeCode` for a column's or agent's name. */
  children?: ReactNode;
  /** Its ways out, in order; none ends the chain. */
  ways: readonly NodeWay[];
  /** It takes the work item in: every node but an event. */
  input?: boolean;
  /** What sits in a port, like a canvas's handle: `in`, or a way out's id. */
  port?: (slot: string) => ReactNode;
  /** It is the one the inspector shows: the accent edge. */
  selected?: boolean;
  mark?: NodeMark;
  /** Off a followed item's path: at 40%. */
  faded?: boolean;
  /** Over it, saying what is going on: where an item is, a stop, a problem. */
  tag?: NodeTagProps;
  /** 165 wide, for a busy canvas, instead of 180. */
  narrow?: boolean;
  /** Over the whole node, like where a wire is let go on it. */
  overlay?: ReactNode;
  className?: string;
}

// The edge a mark gives, in its state's colour; picked wins.
const EDGE: Record<NodeMark, string> = {
  path: 'border-faint',
  here: 'border-working',
  stopped: 'border-needs-you',
  problem: 'border-failed',
  warning: 'border-needs-you',
};

const TONE_TEXT: Record<NodeTagTone, string> = {
  working: 'text-working',
  'needs-you': 'text-needs-you',
  failed: 'text-failed',
};

const TONE_EDGE: Record<NodeTagTone, string> = {
  working: 'border-working',
  'needs-you': 'border-needs-you',
  failed: 'border-failed',
};

/** A column's, agent's or value's name in a node's line: mono and bright. */
export function NodeCode({children}: {children: ReactNode}) {
  return <code className="font-mono text-caption text-fg">{children}</code>;
}

/** A port: an 8 square on the node's edge, with what the canvas puts in it. */
function Port({
  slot,
  children,
  className,
}: {
  slot: string;
  children?: ReactNode;
  className: string;
}) {
  return (
    <span
      data-port={slot}
      className={cn(
        'absolute size-8 border border-control-line bg-raised',
        className,
      )}
    >
      {children}
    </span>
  );
}

/** A tag 28 above a node, in its state's colour. */
function NodeTag({icon, text, tone, spin}: NodeTagProps) {
  return (
    <span
      role="status"
      className={cn(
        'absolute -top-29 -left-1 flex items-center gap-6 border bg-raised px-8 py-4 text-small whitespace-nowrap text-fg-soft',
        'transition duration-180 starting:opacity-0',
        TONE_EDGE[tone],
      )}
    >
      <Icon
        icon={icon}
        size={12}
        className={cn(TONE_TEXT[tone], spin && 'animate-spin-slow')}
      />
      {text}
    </span>
  );
}

/**
 * One small panel of a workflow's graph (handover §6, A node): a stripe in
 * its kind's colour, its icon and name, one line of what it does, and its
 * ports: one in on the left (not on an event), one out on the right, or a
 * row each for a check's ways out.
 */
export function GraphNode({
  kind,
  icon,
  name,
  label,
  locked,
  children,
  ways,
  input,
  port,
  selected,
  mark,
  faded,
  tag,
  narrow,
  overlay,
  className,
}: GraphNodeProps) {
  const rows = ways.filter(w => w.label !== undefined);
  const single = ways.find(w => w.label === undefined);
  return (
    <div
      {...(label ? {role: 'group', 'aria-label': label} : {})}
      data-kind={kind}
      data-mark={mark}
      data-selected={selected ? '' : undefined}
      data-faded={faded ? '' : undefined}
      className={cn(
        'relative flex flex-col border bg-raised transition-[border-color,opacity] duration-180',
        narrow ? 'w-165' : 'w-180',
        selected ? 'border-accent-ink' : mark ? EDGE[mark] : 'border-edge',
        faded && 'opacity-40',
        className,
      )}
    >
      {/* Where the item is now breathes while its agent works. */}
      {mark === 'here' && !selected && (
        <span
          aria-hidden
          className="pointer-events-none absolute -inset-1 border border-working motion-safe:animate-breathe"
        />
      )}
      <span aria-hidden className={cn('h-2 shrink-0', KIND_FILL[kind])} />
      <div className="flex items-center gap-6 px-10 pt-6 pb-2">
        <Icon icon={icon} size={12} className={KIND_TEXT[kind]} />
        <span className="min-w-0 flex-1 truncate text-body font-semibold text-fg">
          {name}
        </span>
        {locked && (
          <Icon
            icon={Lock}
            size={12}
            label="Always on the canvas"
            className="text-faint"
          />
        )}
      </div>
      {children !== undefined && (
        <p
          className={cn(
            // The body's space under it is a margin, so the clamp hides a third line whole.
            'line-clamp-2 px-10 text-small leading-[1.4] break-words text-muted',
            rows.length > 0 ? 'mb-4' : 'mb-8',
          )}
        >
          {children}
        </p>
      )}
      {rows.length > 0 && (
        <div className="flex flex-col pb-6">
          {rows.map(way => (
            <div
              key={way.id}
              data-way={way.id}
              className={cn(
                'relative flex h-18 items-center justify-end gap-6 px-10 text-caption',
                way.rest ? 'text-faint' : 'text-muted',
              )}
            >
              {way.color && <ColumnMark color={way.color} decorative />}
              <span title={way.hint} className="truncate">
                {way.label}
              </span>
              <Port slot={way.id} className="top-5 -right-5">
                {port?.(way.id)}
              </Port>
            </div>
          ))}
        </div>
      )}
      {input && (
        <Port slot="in" className="top-11 -left-5">
          {port?.('in')}
        </Port>
      )}
      {single && (
        <Port slot={single.id} className="top-11 -right-5">
          {port?.(single.id)}
        </Port>
      )}
      {tag && <NodeTag {...tag} />}
      {overlay}
    </div>
  );
}
