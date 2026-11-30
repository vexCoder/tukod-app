import {describe, expect, it} from 'vite-plus/test';
import type {Column, Transition} from '@/lib/api';
import {
  canConnect,
  curveBetween,
  edgesFrom,
  nextSpot,
  nodesFrom,
  snap,
  viewFor,
  type ColumnNode,
  type Rect,
  MIN_ZOOM,
} from './canvas';

const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};

const column = (id: string, x: number, y = 0): Column => ({
  id,
  workflowId: 'wf1',
  name: id,
  position: 1,
  x,
  y,
  kind: 'manual',
  category: 'started',
  color: 'gray',
  prompt: '',
  canEdit: false,
  session: 'item',
  onEnter: [],
  onLeave: [],
  ...stamped,
});

const transition = (id: string, from: string, to: string): Transition => ({
  id,
  workflowId: 'wf1',
  fromColumnId: from,
  toColumnId: to,
  name: `${from} to ${to}`,
  trigger: 'manual',
  prompt: '',
  formLabel: null,
  before: [],
  after: [],
  ...stamped,
});

describe('nodesFrom', () => {
  it('puts each column where it was left, named', () => {
    const todo = column('todo', 0);
    const doing = column('doing', 300, 40);

    expect(nodesFrom([todo, doing])).toEqual([
      {
        id: 'todo',
        type: 'column',
        position: {x: 0, y: 0},
        ariaLabel: 'todo',
        data: {column: todo},
      },
      {
        id: 'doing',
        type: 'column',
        position: {x: 300, y: 40},
        ariaLabel: 'doing',
        data: {column: doing},
      },
    ]);
  });

  it('keeps what was measured, and where a card being dragged is now', () => {
    const todo = column('todo', 0);
    const doing = column('doing', 300);
    const drawn: ColumnNode[] = [
      {
        id: 'todo',
        type: 'column',
        position: {x: 0, y: 0},
        measured: {width: 150, height: 44},
        data: {column: todo},
      },
      {
        id: 'doing',
        type: 'column',
        position: {x: 412, y: 96},
        dragging: true,
        measured: {width: 150, height: 44},
        data: {column: doing},
      },
    ];

    const [first, second] = nodesFrom(
      [{...todo, x: 20, name: 'Todo'}, doing],
      drawn,
    );

    expect(first).toEqual({
      id: 'todo',
      type: 'column',
      position: {x: 20, y: 0},
      ariaLabel: 'Todo',
      measured: {width: 150, height: 44},
      data: {column: {...todo, x: 20, name: 'Todo'}},
    });
    expect(second?.position).toEqual({x: 412, y: 96});
    expect(second?.dragging).toBe(true);
  });
});

describe('edgesFrom', () => {
  it('draws each transition between its columns, named, the picked one picked and new ones fresh', () => {
    const start = transition('t1', 'todo', 'doing');
    const finish = transition('t2', 'doing', 'review');

    expect(
      edgesFrom(
        [start, finish],
        {kind: 'transition', id: 't2'},
        new Set(['t1']),
      ),
    ).toEqual([
      {
        id: 't1',
        type: 'transition',
        source: 'todo',
        target: 'doing',
        ariaLabel: 'todo to doing',
        selected: false,
        data: {transition: start, fresh: true},
      },
      {
        id: 't2',
        type: 'transition',
        source: 'doing',
        target: 'review',
        ariaLabel: 'doing to review',
        selected: true,
        data: {transition: finish, fresh: false},
      },
    ]);
  });

  it('picks no transition while a column is picked', () => {
    const [edge] = edgesFrom([transition('t1', 'a', 'b')], {
      kind: 'column',
      id: 't1',
    });

    expect(edge?.selected).toBe(false);
  });
});

describe('snap', () => {
  it('settles a point on the nearest corner of the 20px grid', () => {
    expect(snap({x: 949, y: 191})).toEqual({x: 940, y: 200});
    expect(snap({x: -9, y: 10})).toEqual({x: 0, y: 20});
  });
});

describe('nextSpot', () => {
  it('is right of the rightmost column, level with it; or the start when there is none', () => {
    expect(nextSpot([])).toEqual({x: 0, y: 0});
    expect(nextSpot([column('a', 600, 80), column('b', 100, 0)])).toEqual({
      x: 880,
      y: 80,
    });
  });
});

describe('canConnect', () => {
  const ways = [transition('t1', 'a', 'b')];

  it('takes one transition each way between two columns', () => {
    expect(canConnect(ways, 'b', 'a')).toBe(true);
    expect(canConnect(ways, 'a', 'b')).toBe(false);
  });

  it("doesn't lead a column back into itself", () => {
    expect(canConnect([], 'a', 'a')).toBe(false);
  });
});

describe('viewFor', () => {
  it('zooms out no further than the canvas lets it, however small the room', () => {
    const cards: Rect[] = [
      {x: 0, y: 0, width: 150, height: 44},
      {x: 840, y: 0, width: 150, height: 44},
    ];

    expect(viewFor(cards, {width: 126, height: 800}).zoom).toBe(MIN_ZOOM);
    expect(MIN_ZOOM).toBe(0.25);
  });

  const card = (x: number, y: number): Rect => ({x, y, width: 150, height: 44});
  // The Default workflow as the design lays it out.
  const design = [card(0, 0), card(260, 0), card(520, 0), card(520, 280)];

  it('shows the workflow life size, its first column where the design’s is, beside the inspector', () => {
    expect(viewFor(design, {width: 812, height: 864})).toEqual({
      x: 40,
      y: 220,
      zoom: 1,
    });
  });

  it('keeps the first column 40px in from the left, wherever the columns are', () => {
    const moved = design.map(c => ({...c, x: c.x + 200, y: c.y - 100}));

    expect(viewFor(moved, {width: 812, height: 864})).toEqual({
      x: -160,
      y: 320,
      zoom: 1,
    });
  });

  it('zooms out until the workflow fits between the bars, never in past life size', () => {
    // 670 wide fits in 335 of room: half size.
    expect(viewFor(design, {width: 455, height: 864}).zoom).toBe(0.5);
    // 504 high, with its curves, fits in 252 of room: half size.
    expect(viewFor(design, {width: 812, height: 396})).toEqual({
      x: 40,
      y: 72 + 20,
      zoom: 0.5,
    });
    expect(viewFor([card(0, 0)], {width: 3000, height: 3000}).zoom).toBe(1);
  });

  it('starts an empty workflow at life size, mid-height on the left', () => {
    expect(viewFor([], {width: 812, height: 864})).toEqual({
      x: 40,
      y: 410,
      zoom: 1,
    });
  });
});

describe('curveBetween', () => {
  // The cards as the design's Workflow editor lays them out.
  const card = (x: number, y: number): Rect => ({x, y, width: 150, height: 44});
  const todo = card(40, 220);
  const doing = card(300, 220);
  const review = card(560, 220);
  const done = card(560, 500);

  it('arcs over the row to the next column on the right, edge to edge', () => {
    const start = curveBetween(todo, doing);

    expect(start).toMatchObject({
      start: {x: 190, y: 242},
      c1: {x: 240, y: 196},
      c2: {x: 250, y: 196},
      end: {x: 300, y: 242},
      path: 'M190,242 C240,196 250,196 300,242',
      middle: {x: 245, y: 207.5},
    });
    expect(curveBetween(doing, review).path).toBe(
      'M450,242 C500,196 510,196 560,242',
    );
  });

  it('sags under the row on a way back to the left, bottom to bottom', () => {
    expect(curveBetween(review, doing)).toMatchObject({
      start: {x: 590, y: 264},
      c1: {x: 570, y: 414},
      c2: {x: 415, y: 414},
      end: {x: 375, y: 264},
      middle: {x: 490, y: 376.5},
    });
  });

  it('bows right going down, and left coming back up, so the two never meet', () => {
    expect(curveBetween(review, done)).toMatchObject({
      start: {x: 670, y: 264},
      c1: {x: 730, y: 344},
      c2: {x: 730, y: 420},
      end: {x: 670, y: 500},
    });
    expect(curveBetween(done, review)).toMatchObject({
      start: {x: 600, y: 500},
      c1: {x: 540, y: 420},
      c2: {x: 540, y: 344},
      end: {x: 600, y: 264},
    });
  });

  it('ends in an arrowhead at the column it leads to, pointing the way it comes in', () => {
    const {arrow} = curveBetween(todo, doing);
    const corners = [...arrow.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map(m => ({
      x: Number(m[1]),
      y: Number(m[2]),
    }));

    expect(arrow).toMatch(/^M300,242 L[\d.]+,[\d.]+ L[\d.]+,[\d.]+ Z$/);
    // The design's arrowhead: its tip at the card, its back corners here.
    expect(corners[1]?.x).toBeCloseTo(292.34, 0);
    expect(corners[1]?.y).toBeCloseTo(239.68, 0);
    expect(corners[2]?.x).toBeCloseTo(297.05, 0);
    expect(corners[2]?.y).toBeCloseTo(234.56, 0);
  });
});
