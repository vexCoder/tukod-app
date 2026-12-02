// Where things are on the workflow canvas (handover §6): the curves wires
// are drawn as, the dashed lines from a Send to the events its agent fires,
// the grid a node settles on, and the view that fits the whole graph.

export interface Point {
  x: number;
  y: number;
}

/** Where a node is on the canvas, and its size. */
export interface Rect extends Point {
  width: number;
  height: number;
}

/** A node's size before the canvas has measured it. */
export const NODE = {width: 180, height: 56} as const;

/** The dot grid a node let go settles on: a dot every 12px. */
export const GRID = 12;

/** As far out as the canvas zooms. */
export const MIN_ZOOM = 0.25;

/** An arrowhead's length, and half its width. */
const ARROW_LENGTH = 7;
const ARROW_HALF = 3.5;

/** A curve on the canvas: its SVG path, its middle for a label, and its arrowhead's. */
export interface Curve {
  path: string;
  middle: Point;
  arrow?: string;
}

const round = (n: number) => Math.round(n * 100) / 100;
const xy = ({x, y}: Point) => `${round(x)},${round(y)}`;

/** The point halfway along a cubic Bézier. */
function halfway(a: Point, b: Point, c: Point, d: Point): Point {
  return {
    x: round((a.x + 3 * b.x + 3 * c.x + d.x) / 8),
    y: round((a.y + 3 * b.y + 3 * c.y + d.y) / 8),
  };
}

/**
 * A wire from a way out to a way in: a cubic whose two control points lie
 * level with each end, 0.45 of the gap across apart, kept to 10–60, with a
 * filled arrowhead 7 long at the way in.
 */
export function wireCurve(from: Point, to: Point): Curve {
  const reach = Math.min(60, Math.max(10, 0.45 * Math.abs(to.x - from.x)));
  const c1 = {x: from.x + reach, y: from.y};
  const c2 = {x: to.x - reach, y: to.y};
  const base = to.x - ARROW_LENGTH;
  return {
    path: `M${xy(from)} C${xy(c1)} ${xy(c2)} ${xy(to)}`,
    middle: halfway(from, c1, c2, to),
    arrow: `M${xy(to)} L${xy({x: base, y: to.y - ARROW_HALF})} L${xy({x: base, y: to.y + ARROW_HALF})} Z`,
  };
}

/**
 * The dashed line from a Send's bottom middle to the top middle of an event
 * its agent fires: it leaves going down and arrives coming down, bowing by
 * half the height between them, kept to 30–120.
 */
export function firesCurve(send: Rect, event: Rect): Curve {
  const from = {x: send.x + send.width / 2, y: send.y + send.height};
  const to = {x: event.x + event.width / 2, y: event.y};
  const bow = Math.min(120, Math.max(30, Math.abs(to.y - from.y) / 2));
  const c1 = {x: from.x, y: from.y + bow};
  const c2 = {x: to.x, y: to.y - bow};
  return {
    path: `M${xy(from)} C${xy(c1)} ${xy(c2)} ${xy(to)}`,
    middle: halfway(from, c1, c2, to),
  };
}

/** The grid point nearest this one. */
export function snap({x, y}: Point): Point {
  return {
    x: Math.round(x / GRID) * GRID || 0,
    y: Math.round(y / GRID) * GRID || 0,
  };
}

/**
 * Where a node moved from the keyboard goes: one grid step from where it
 * was, the way it was nudged on each axis.
 */
export function stepTowards(from: Point, nudged: Point): Point {
  const step = (was: number, now: number) => was + Math.sign(now - was) * GRID;
  return {x: step(from.x, nudged.x), y: step(from.y, nudged.y)};
}

/** Where the canvas looks from, and how near. */
export interface View extends Point {
  zoom: number;
}

/** How far a fitted graph keeps from the canvas's edges: clear of the bars floating on it, and of the tags over its nodes. */
const FIT = {left: 40, right: 40, top: 80, bottom: 72} as const;

/**
 * Where the canvas looks to show the whole graph: at most life size, its
 * leftmost node 40 in from the left, and centred between the bars.
 */
export function viewFor(
  nodes: readonly Rect[],
  canvas: {width: number; height: number},
): View {
  const room = {
    width: canvas.width - FIT.left - FIT.right,
    height: canvas.height - FIT.top - FIT.bottom,
  };
  if (nodes.length === 0) return {x: FIT.left, y: FIT.top, zoom: 1};
  const left = Math.min(...nodes.map(n => n.x));
  const right = Math.max(...nodes.map(n => n.x + n.width));
  const top = Math.min(...nodes.map(n => n.y));
  const bottom = Math.max(...nodes.map(n => n.y + n.height));
  const zoom = Math.max(
    MIN_ZOOM,
    Math.min(1, room.width / (right - left), room.height / (bottom - top)),
  );
  return {
    x: round(FIT.left - left * zoom),
    y: round(FIT.top + (room.height - (bottom - top) * zoom) / 2 - top * zoom),
    zoom,
  };
}
