import {describe, expect, it} from 'vite-plus/test';
import {
  firesCurve,
  MIN_ZOOM,
  snap,
  stepTowards,
  viewFor,
  wireCurve,
} from './geometry';

describe('wireCurve', () => {
  it('puts its control points level with each end, 0.45 of the gap across', () => {
    // 100 across: 45 out from each end.
    expect(wireCurve({x: 0, y: 10}, {x: 100, y: 50}).path).toBe(
      'M0,10 C45,10 55,50 100,50',
    );
  });

  it('keeps the control points between 10 and 60 out, however near or far the ends', () => {
    expect(wireCurve({x: 0, y: 0}, {x: 10, y: 40}).path).toBe(
      'M0,0 C10,0 0,40 10,40',
    );
    expect(wireCurve({x: 0, y: 0}, {x: 400, y: 0}).path).toBe(
      'M0,0 C60,0 340,0 400,0',
    );
    // Going back left, the gap is still across.
    expect(wireCurve({x: 200, y: 0}, {x: 0, y: 100}).path).toBe(
      'M200,0 C260,0 -60,100 0,100',
    );
  });

  it('ends in a filled arrowhead 7 long at the way in, and has its middle halfway along', () => {
    const curve = wireCurve({x: 0, y: 0}, {x: 100, y: 40});

    expect(curve.arrow).toBe('M100,40 L93,36.5 L93,43.5 Z');
    expect(curve.middle).toEqual({x: 50, y: 20});
  });
});

describe('firesCurve', () => {
  it('runs from the Send’s bottom middle to the event’s top middle, bowing half the height', () => {
    const send = {x: 500, y: 140, width: 180, height: 60};
    const event = {x: 0, y: 400, width: 180, height: 50};

    // From 590,200 to 90,400: 200 down, bowing 100.
    expect(firesCurve(send, event)).toEqual({
      path: 'M590,200 C590,300 90,300 90,400',
      middle: {x: 340, y: 300},
    });
  });

  it('bows at least 30 and at most 120', () => {
    const send = {x: 0, y: 0, width: 100, height: 40};

    expect(firesCurve(send, {x: 0, y: 50, width: 100, height: 40}).path).toBe(
      'M50,40 C50,70 50,20 50,50',
    );
    expect(firesCurve(send, {x: 0, y: 1040, width: 100, height: 40}).path).toBe(
      'M50,40 C50,160 50,920 50,1040',
    );
  });
});

describe('snap', () => {
  it('settles a point on the 12px grid', () => {
    expect(snap({x: 17, y: -5})).toEqual({x: 12, y: 0});
    expect(snap({x: 18, y: 30})).toEqual({x: 24, y: 36});
  });
});

describe('viewFor', () => {
  it('shows the graph at life size, 40 in from the left and centred between the bars', () => {
    // Room: 1000 - 80 across, 700 - 152 down.
    const view = viewFor(
      [
        {x: 0, y: 0, width: 180, height: 60},
        {x: 520, y: 280, width: 180, height: 60},
      ],
      {width: 1000, height: 700},
    );

    expect(view).toEqual({x: 40, y: 80 + (548 - 340) / 2, zoom: 1});
  });

  it('zooms out to fit a graph too big for the canvas, never past the furthest out', () => {
    const wide = viewFor([{x: 100, y: 0, width: 1840, height: 60}], {
      width: 1000,
      height: 700,
    });
    expect(wide.zoom).toBe(0.5);
    expect(wide.x).toBe(40 - 100 * 0.5);

    const huge = viewFor([{x: 0, y: 0, width: 100_000, height: 60}], {
      width: 1000,
      height: 700,
    });
    expect(huge.zoom).toBe(MIN_ZOOM);
  });

  it('looks from the top left of the room when there is nothing to show', () => {
    expect(viewFor([], {width: 1000, height: 700})).toEqual({
      x: 40,
      y: 80,
      zoom: 1,
    });
  });
});

describe('stepTowards', () => {
  it('moves one grid step the way a node was nudged, on each axis', () => {
    expect(stepTowards({x: 24, y: 48}, {x: 29, y: 48})).toEqual({x: 36, y: 48});
    expect(stepTowards({x: 24, y: 48}, {x: 24, y: 47})).toEqual({x: 24, y: 36});
    expect(stepTowards({x: 24, y: 48}, {x: 24, y: 48})).toEqual({x: 24, y: 48});
  });
});
