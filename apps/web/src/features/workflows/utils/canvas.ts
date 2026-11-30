// The workflow canvas's model: a workflow's columns are cards where they were
// left, and its transitions are curves between them. Picking either shows it
// in the inspector. What is drawn is saved as it changes.
import type {Edge, Node} from '@xyflow/react';
import type {Column, Transition} from '@/lib/api';

export type ColumnNode = Node<{column: Column}, 'column'>;
export type TransitionEdge = Edge<
  {transition: Transition; fresh: boolean},
  'transition'
>;

/** What the inspector shows: a column, a transition, or nothing. */
export type Picked = {kind: 'column' | 'transition'; id: string} | null;

export interface Point {
  x: number;
  y: number;
}

/** Where a card is on the canvas, and its size. */
export interface Rect extends Point {
  width: number;
  height: number;
}

/** A column's card, as the design draws it. */
export const CARD = {width: 150, height: 44} as const;

/** The canvas's grid: a card let go settles on it. */
export const GRID = 20;

/** Where the canvas looks from, and how near: what React Flow calls its viewport. */
export interface View extends Point {
  zoom: number;
}

/** How far a fitted workflow keeps from the canvas's edges: clear of the bars floating on it. */
const FIT = {left: 40, right: 80, top: 72, bottom: 72} as const;
/** As far out as the canvas zooms. */
export const MIN_ZOOM = 0.25;
/** How far the curves reach over the cards' rows, and under them. */
const REACH = {over: 40, under: 140} as const;

/**
 * Where the canvas looks to show the whole workflow, as the design lays it
 * out: at most life size, its leftmost column 40px in from the left, and
 * its rows, with the curves over and under them, centred between the bars.
 * Left-aligned, it stays in view when the inspector opens beside it.
 */
export function viewFor(
  cards: readonly Rect[],
  canvas: {width: number; height: number},
): View {
  const room = {
    width: canvas.width - FIT.left - FIT.right,
    height: canvas.height - FIT.top - FIT.bottom,
  };
  if (cards.length === 0) {
    return {
      x: FIT.left,
      y: Math.round(FIT.top + (room.height - CARD.height) / 2),
      zoom: 1,
    };
  }
  const left = Math.min(...cards.map(c => c.x));
  const right = Math.max(...cards.map(c => c.x + c.width));
  const top = Math.min(...cards.map(c => c.y)) - REACH.over;
  const bottom = Math.max(...cards.map(c => c.y + c.height)) + REACH.under;
  // Never smaller than the editor lets it zoom out to, however small the room.
  const zoom = Math.max(
    MIN_ZOOM,
    Math.min(1, room.width / (right - left), room.height / (bottom - top)),
  );
  return {
    x: FIT.left - left * zoom,
    y: FIT.top + (room.height - (bottom - top) * zoom) / 2 - top * zoom,
    zoom,
  };
}

/** The point on the grid nearest this one. */
export function snap({x, y}: Point): Point {
  return {
    x: Math.round(x / GRID) * GRID || 0,
    y: Math.round(y / GRID) * GRID || 0,
  };
}

/**
 * The columns as cards, where they were left. What the canvas measured of
 * each, and where one being dragged is now, stay from the cards drawn before.
 */
export function nodesFrom(
  columns: readonly Column[],
  drawn: readonly ColumnNode[] = [],
): ColumnNode[] {
  return columns.map(column => {
    const before = drawn.find(n => n.id === column.id);
    const node: ColumnNode = {
      id: column.id,
      type: 'column',
      position: before?.dragging ? before.position : {x: column.x, y: column.y},
      ariaLabel: column.name,
      data: {column},
    };
    if (before?.measured) node.measured = before.measured;
    if (before?.dragging) node.dragging = true;
    return node;
  });
}

/**
 * The transitions as curves, named for who reads them. `fresh` ones were
 * just made, so they draw themselves in.
 */
export function edgesFrom(
  transitions: readonly Transition[],
  picked: Picked,
  fresh: ReadonlySet<string> = new Set(),
): TransitionEdge[] {
  return transitions.map(transition => ({
    id: transition.id,
    type: 'transition',
    source: transition.fromColumnId,
    target: transition.toColumnId,
    ariaLabel: transition.name,
    selected: picked?.kind === 'transition' && picked.id === transition.id,
    data: {transition, fresh: fresh.has(transition.id)},
  }));
}

/** How far right of the rightmost column a new one goes. */
const STEP = 280;

/** Where a new column goes: right of the rightmost one, level with it; or the start when there is none. */
export function nextSpot(columns: readonly Column[]): Point {
  const rightmost = columns.reduce<Column | undefined>(
    (far, c) => (far === undefined || c.x > far.x ? c : far),
    undefined,
  );
  if (!rightmost) return {x: 0, y: 0};
  return {x: rightmost.x + STEP, y: rightmost.y};
}

/**
 * Whether a transition can go from one column to another: not back into the
 * one it leaves, and not where one already goes that way.
 */
export function canConnect(
  transitions: readonly Transition[],
  from: string,
  to: string,
): boolean {
  if (from === to) return false;
  return !transitions.some(t => t.fromColumnId === from && t.toColumnId === to);
}

/** A transition's curve: its path, its middle where its pill sits, and its arrowhead. */
export interface Curve {
  start: Point;
  /** The two control points of its cubic Bézier. */
  c1: Point;
  c2: Point;
  end: Point;
  /** The SVG path along it. */
  path: string;
  middle: Point;
  /** The SVG path of the arrowhead at its end. */
  arrow: string;
}

/** How high a curve to the next column on the right arcs over the row. */
const ARC = 46;
/** How far from a card's middle a way down leaves, and a way back under leaves. */
const DOWN_OFFSET = 35;
const BACK_OFFSET = 45;
/** How far a way down or up bows out to its side. */
const BOW = 60;
/** The arrowhead's length, and half its width. */
const ARROW_LENGTH = 7;
const ARROW_HALF = 3.5;

/**
 * The curve a transition is drawn as, from the card it leaves to the one it
 * leads to, as the design draws them. Side by side, one going right leaves
 * the right edge and arcs over to the next card's left edge; one going left
 * (a way back) leaves the bottom and sags under the row. One above the
 * other, it leaves the bottom going down and the top going up, each bowing
 * to its own side, so a way down and a way back up never lie on one line.
 */
export function curveBetween(from: Rect, to: Rect): Curve {
  const f = middleOf(from);
  const t = middleOf(to);
  const dx = t.x - f.x;
  const dy = t.y - f.y;
  let start: Point;
  let end: Point;
  let c1: Point;
  let c2: Point;
  if (Math.abs(dx) >= Math.abs(dy) && dx >= 0) {
    start = {x: from.x + from.width, y: f.y};
    end = {x: to.x, y: t.y};
    const reach = Math.max(40, (end.x - start.x) / 2.2);
    c1 = {x: start.x + reach, y: start.y - ARC};
    c2 = {x: end.x - reach, y: end.y - ARC};
  } else if (Math.abs(dx) >= Math.abs(dy)) {
    start = {x: f.x - BACK_OFFSET, y: from.y + from.height};
    end = {x: t.x, y: to.y + to.height};
    const sag = Math.min(150, Math.max(60, (start.x - end.x) * 0.7));
    c1 = {x: start.x - 20, y: start.y + sag};
    c2 = {x: end.x + 40, y: end.y + sag};
  } else if (dy > 0) {
    start = {x: f.x + DOWN_OFFSET, y: from.y + from.height};
    end = {x: t.x + DOWN_OFFSET, y: to.y};
    const reach = Math.min(80, Math.max(40, (end.y - start.y) * 0.34));
    c1 = {x: start.x + BOW, y: start.y + reach};
    c2 = {x: end.x + BOW, y: end.y - reach};
  } else {
    start = {x: f.x - DOWN_OFFSET, y: from.y};
    end = {x: t.x - DOWN_OFFSET, y: to.y + to.height};
    const reach = Math.min(80, Math.max(40, (start.y - end.y) * 0.34));
    c1 = {x: start.x - BOW, y: start.y - reach};
    c2 = {x: end.x - BOW, y: end.y + reach};
  }
  [start, c1, c2, end] = [start, c1, c2, end].map(roundPoint) as [
    Point,
    Point,
    Point,
    Point,
  ];
  return {
    start,
    c1,
    c2,
    end,
    path: `M${xy(start)} C${xy(c1)} ${xy(c2)} ${xy(end)}`,
    middle: roundPoint({
      x: (start.x + 3 * c1.x + 3 * c2.x + end.x) / 8,
      y: (start.y + 3 * c1.y + 3 * c2.y + end.y) / 8,
    }),
    arrow: arrowAt(end, c2.x === end.x && c2.y === end.y ? start : c2),
  };
}

/** The arrowhead at `tip`, pointing the way the curve comes in from `back`. */
function arrowAt(tip: Point, back: Point): string {
  const length = Math.hypot(tip.x - back.x, tip.y - back.y) || 1;
  const along = {x: (tip.x - back.x) / length, y: (tip.y - back.y) / length};
  const base = {
    x: tip.x - along.x * ARROW_LENGTH,
    y: tip.y - along.y * ARROW_LENGTH,
  };
  const left = {
    x: base.x - along.y * ARROW_HALF,
    y: base.y + along.x * ARROW_HALF,
  };
  const right = {
    x: base.x + along.y * ARROW_HALF,
    y: base.y - along.x * ARROW_HALF,
  };
  return `M${xy(tip)} L${xy(roundPoint(left))} L${xy(roundPoint(right))} Z`;
}

function middleOf(rect: Rect): Point {
  return {x: rect.x + rect.width / 2, y: rect.y + rect.height / 2};
}

function roundPoint({x, y}: Point): Point {
  return {x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100};
}

function xy({x, y}: Point): string {
  return `${x},${y}`;
}
