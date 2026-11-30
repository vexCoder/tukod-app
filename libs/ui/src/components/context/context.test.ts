import {describe, expect, it} from 'vite-plus/test';
import {
  cellsOf,
  type ContextReportView,
  nearFull,
  rowColour,
  segmentsOf,
  shareOf,
  tokensOf,
} from './context';

/** A report of a 1M window with these rows. */
function report(rows: ContextReportView['rows']): ContextReportView {
  const used = rows
    .filter(row => row.kind === 'used')
    .reduce((sum, row) => sum + row.tokens, 0);
  return {model: null, used, size: 1_000_000, rows, details: []};
}

/** The cells, as a short string: g, b, p… for used colours' initials, B buffer, . free. */
const look = (cells: ReturnType<typeof cellsOf>) =>
  cells
    .map(cell =>
      cell.kind === 'free' ? '.' : cell.kind === 'buffer' ? 'B' : cell.colour,
    )
    .join(' ');

describe('shareOf', () => {
  it('is the window in use, in whole percent', () => {
    expect(shareOf(538_400, 1_000_000)).toBe(54);
    expect(shareOf(19_334, 1_000_000)).toBe(2);
    expect(shareOf(0, 1_000_000)).toBe(0);
  });

  it('goes past 100 once over the window', () => {
    expect(shareOf(1_100_000, 1_000_000)).toBe(110);
  });

  it('is nothing for a window of no size', () => {
    expect(shareOf(10, 0)).toBe(0);
  });
});

describe('nearFull', () => {
  it('is from 85% on', () => {
    expect(nearFull(84)).toBe(false);
    expect(nearFull(85)).toBe(true);
    expect(nearFull(110)).toBe(true);
  });
});

describe('tokensOf', () => {
  it('says a count in a few characters', () => {
    expect(tokensOf(457)).toBe('457');
    expect(tokensOf(19_334)).toBe('19.3K');
    expect(tokensOf(538_400)).toBe('538.4K');
    expect(tokensOf(33_000)).toBe('33K');
    expect(tokensOf(1_000_000)).toBe('1M');
    expect(tokensOf(1_250_000)).toBe('1.3M');
  });
});

describe('rowColour', () => {
  it('takes the colours in the design’s order, then starts again', () => {
    expect(Array.from({length: 11}, (_, place) => rowColour(place))).toEqual([
      'gray',
      'blue',
      'purple',
      'pink',
      'amber',
      'indigo',
      'teal',
      'green',
      'orange',
      'red',
      'gray',
    ]);
  });
});

describe('cellsOf', () => {
  it('gives each used row its share of 100 cells in its colour, then the buffer, then free space', () => {
    const cells = cellsOf(
      report([
        {name: 'System prompt', tokens: 30_000, kind: 'used'},
        {name: 'Messages', tokens: 20_000, kind: 'used'},
        {name: 'Autocompact buffer', tokens: 20_000, kind: 'buffer'},
        {name: 'Free space', tokens: 930_000, kind: 'free'},
        {name: 'MCP tools', tokens: 6_000, kind: 'deferred'},
      ]),
    );

    expect(cells).toHaveLength(100);
    expect(look(cells)).toBe(
      ['gray gray gray', 'blue blue', 'B B', ...Array(93).fill('.')].join(' '),
    );
  });

  it('gives a used row too small for a cell one anyway', () => {
    const cells = cellsOf(
      report([
        {name: 'Messages', tokens: 10, kind: 'used'},
        {name: 'Empty', tokens: 0, kind: 'used'},
        {name: 'Skills', tokens: 400, kind: 'used'},
      ]),
    );

    expect(look(cells.slice(0, 3))).toBe('gray purple .');
  });

  it('lets the buffer give way when the window is over full', () => {
    const cells = cellsOf(
      report([
        {name: 'Messages', tokens: 990_000, kind: 'used'},
        {name: 'Autocompact buffer', tokens: 33_000, kind: 'buffer'},
      ]),
    );

    expect(cells).toHaveLength(100);
    expect(cells.filter(cell => cell.kind === 'used')).toHaveLength(99);
    expect(cells.filter(cell => cell.kind === 'buffer')).toHaveLength(1);
    expect(cells.filter(cell => cell.kind === 'free')).toHaveLength(0);
  });

  it('keeps to 100 cells even when the used rows alone are over', () => {
    const cells = cellsOf(
      report([
        {name: 'Messages', tokens: 900_000, kind: 'used'},
        {name: 'Tools', tokens: 300_000, kind: 'used'},
      ]),
    );

    expect(cells).toHaveLength(100);
    expect(cells.filter(cell => cell.kind !== 'used')).toHaveLength(0);
  });
});

describe('segmentsOf', () => {
  /** The segments, their shares to three places. */
  const rounded = (segments: ReturnType<typeof segmentsOf>) =>
    segments.map(segment => ({
      ...segment,
      share: Number(segment.share.toFixed(3)),
    }));

  it('gives each used row its share in its colour, then the buffer', () => {
    expect(
      rounded(
        segmentsOf(
          report([
            {name: 'System prompt', tokens: 30_000, kind: 'used'},
            {name: 'Messages', tokens: 200_000, kind: 'used'},
            {name: 'Free space', tokens: 737_000, kind: 'free'},
            {name: 'Autocompact buffer', tokens: 33_000, kind: 'buffer'},
            {name: 'MCP tools', tokens: 6_000, kind: 'deferred'},
          ]),
        ),
      ),
    ).toEqual([
      {kind: 'used', colour: 'gray', share: 3},
      {kind: 'used', colour: 'blue', share: 20},
      {kind: 'buffer', share: 3.3},
    ]);
  });

  it('keeps a used row too small to see, for the bar to show at its least', () => {
    const segments = segmentsOf(
      report([{name: 'Messages', tokens: 10, kind: 'used'}]),
    );

    expect(rounded(segments)).toEqual([
      {kind: 'used', colour: 'gray', share: 0.001},
    ]);
  });

  it('stops at the window’s end, the buffer first to go', () => {
    expect(
      rounded(
        segmentsOf(
          report([
            {name: 'Messages', tokens: 990_000, kind: 'used'},
            {name: 'Autocompact buffer', tokens: 33_000, kind: 'buffer'},
          ]),
        ),
      ),
    ).toEqual([
      {kind: 'used', colour: 'gray', share: 99},
      {kind: 'buffer', share: 1},
    ]);
  });
});
