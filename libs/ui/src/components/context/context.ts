// How a session's context report reads on screen: its share of the window,
// its token counts in words, each row's colour, and the grid's cells
// (design/tukod.figcraft, Components — Context).

/** One row of a context report, like System prompt or Free space. */
export interface ContextRowView {
  name: string;
  tokens: number;
  kind: 'used' | 'free' | 'buffer' | 'deferred';
}

/** One item of a detail group, like an MCP tool and its server. */
export interface ContextItemView {
  name: string;
  tokens: number;
  from: string | null;
}

/** Some of what the rows are made of, in a group the agent names. */
export interface ContextDetailView {
  name: string;
  items: readonly ContextItemView[];
}

/** What fills a context window, for any agent: tukod's report, as the API gives it. */
export interface ContextReportView {
  model: string | null;
  used: number;
  size: number;
  rows: readonly ContextRowView[];
  details: readonly ContextDetailView[];
}

/** From this share on, the window is near full and its figure turns orange. */
export const NEAR_FULL = 85;

/** How much of the window is in use, in whole percent. Over 100 when over. */
export function shareOf(used: number, size: number): number {
  if (size <= 0) return 0;
  return Math.round((used / size) * 100);
}

/** Whether a share is near full. */
export function nearFull(share: number): boolean {
  return share >= NEAR_FULL;
}

/** A token count in a few characters: 457, 19.3K, 538.4K, 1M, 1.2M. */
export function tokensOf(count: number): string {
  const short = (value: number, unit: string) =>
    `${Number(value.toFixed(1))}${unit}`;
  if (count >= 1_000_000) return short(count / 1_000_000, 'M');
  if (count >= 1_000) return short(count / 1_000, 'K');
  return String(Math.round(count));
}

/** The colours used rows take, in order of their place among them. */
export const ROW_COLOURS = [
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
] as const;
export type RowColour = (typeof ROW_COLOURS)[number];

/** A used row's colour, by its place among the used rows, the list repeating. */
export function rowColour(place: number): RowColour {
  return ROW_COLOURS[place % ROW_COLOURS.length]!;
}

/** One cell of the grid: a used row's colour, the buffer, or free space. */
export type Cell =
  | {kind: 'used'; colour: RowColour}
  | {kind: 'buffer'}
  | {kind: 'free'};

/** The grid has one cell for each percent of the window. */
export const CELLS = 100;

/**
 * The grid's cells, in the rows' order: each used row's share, at least one
 * cell for any that has tokens, then the buffer, then free space. When used
 * rows and the buffer take more than the window, the buffer gives way first,
 * then the last used rows.
 */
export function cellsOf(report: ContextReportView): Cell[] {
  const share = (tokens: number) =>
    report.size > 0 ? Math.round((tokens / report.size) * CELLS) : 0;
  const cells: Cell[] = [];
  report.rows
    .filter(row => row.kind === 'used')
    .forEach((row, place) => {
      const count = row.tokens > 0 ? Math.max(1, share(row.tokens)) : 0;
      for (let i = 0; i < count; i++) {
        cells.push({kind: 'used', colour: rowColour(place)});
      }
    });
  const buffer = report.rows
    .filter(row => row.kind === 'buffer')
    .reduce((sum, row) => sum + share(row.tokens), 0);
  const used = cells.slice(0, CELLS);
  const room = CELLS - used.length;
  const kept: Cell[] = Array.from({length: Math.min(buffer, room)}, () => ({
    kind: 'buffer',
  }));
  const free: Cell[] = Array.from(
    {length: CELLS - used.length - kept.length},
    () => ({kind: 'free'}),
  );
  return [...used, ...kept, ...free];
}

/** A stretch of the bar: a used row's colour, or the buffer, and its share in percent. */
export type Segment =
  | {kind: 'used'; colour: RowColour; share: number}
  | {kind: 'buffer'; share: number};

/**
 * A read report's bar: one segment per used row, in order, in its colour,
 * then the buffer. Free space is the bare track. Shares are of the window,
 * and stop at its end.
 */
export function segmentsOf(report: ContextReportView): Segment[] {
  const share = (tokens: number) =>
    report.size > 0 ? (tokens / report.size) * 100 : 0;
  const segments: Segment[] = report.rows
    .filter(row => row.kind === 'used')
    .map((row, place) => ({
      kind: 'used' as const,
      colour: rowColour(place),
      share: share(row.tokens),
    }));
  const buffer = report.rows
    .filter(row => row.kind === 'buffer')
    .reduce((sum, row) => sum + share(row.tokens), 0);
  if (buffer > 0) segments.push({kind: 'buffer', share: buffer});
  let room = 100;
  return segments
    .map(segment => {
      const kept = Math.max(0, Math.min(segment.share, room));
      room -= kept;
      return {...segment, share: kept};
    })
    .filter(segment => segment.share > 0 || segment.kind === 'used');
}
