// The board as the person sees it: each column's cards, where a card can go
// by hand, and which cards the window bar's filters leave.
import type {BoardWorkItem, Column, Transition} from '@/lib/api';
import type {LineTone, OneLine} from './one-line';

/** The agent the board's columns are worked by. */
export const AGENT = 'Claude Code';

/** A board: its columns, left to right, and the transitions between them. */
export interface BoardShape {
  columns: readonly Column[];
  transitions: readonly Transition[];
}

/** A card's key on the board, from its work item's number. */
export const cardKey = (number: number): string => `w${number}`;

/** A work item's number, from its card's key. */
export const numberOf = (key: string): number => Number(key.slice(1));

/** Each column's cards by key, in the work items' order. */
export function cardsByColumn(
  columns: readonly Column[],
  items: ReadonlyArray<Pick<BoardWorkItem, 'number' | 'columnId'>>,
): Record<string, string[]> {
  return Object.fromEntries(
    columns.map(column => [
      column.id,
      items.filter(i => i.columnId === column.id).map(i => cardKey(i.number)),
    ]),
  );
}

/** The transitions the person can take out of a column. */
export function movesFrom(
  board: BoardShape,
  columnId: string | null,
): Transition[] {
  return board.transitions.filter(
    t => t.fromColumnId === columnId && t.trigger === 'manual',
  );
}

/** The transition the person takes from one column to another, if any leads there. */
export function moveBetween(
  board: BoardShape,
  from: string | null,
  to: string,
): Transition | undefined {
  return movesFrom(board, from).find(t => t.toColumnId === to);
}

/** The first column work items start in: the first not started. */
export function firstColumn(columns: readonly Column[]): Column | undefined {
  return columns.find(c => c.category === 'unstarted') ?? columns[0];
}

/** The work items Start starts: those in a column not started yet. */
export function unstarted(
  columns: readonly Column[],
  items: ReadonlyArray<Pick<BoardWorkItem, 'number' | 'columnId'>>,
): number[] {
  const waiting = new Set(
    columns.filter(c => c.category === 'unstarted').map(c => c.id),
  );
  return items
    .filter(i => i.columnId !== null && waiting.has(i.columnId))
    .map(i => i.number);
}

/** What a card is doing, as the Status filter picks it. */
export type CardStatus = 'failed' | 'needs-you' | 'working' | 'idle';

export const CARD_STATUSES: ReadonlyArray<{value: CardStatus; label: string}> =
  [
    {value: 'working', label: 'Working'},
    {value: 'needs-you', label: 'Needs you'},
    {value: 'failed', label: 'Failed'},
    {value: 'idle', label: 'Idle'},
  ];

const STATUS_OF: Record<LineTone, CardStatus> = {
  failed: 'failed',
  'needs-you': 'needs-you',
  working: 'working',
  quiet: 'idle',
};

/** A card's status, from its one line. */
export function statusOf(line: OneLine | null): CardStatus {
  return line === null ? 'idle' : STATUS_OF[line.tone];
}

/** How a card looks: red once something failed, glowing while its agent works. */
export function cardStateOf(
  item: Pick<BoardWorkItem, 'sessions'>,
  line: OneLine | null,
): 'idle' | 'working' | 'failed' {
  if (line?.tone === 'failed') return 'failed';
  return item.sessions.some(s => s.status === 'working') ? 'working' : 'idle';
}

/** What the window bar's filters pick. Each empty one leaves every card. */
export interface BoardFilters {
  /** Tags by id: a card with any of them. */
  tags: string[];
  /** Columns by id: only these columns show. */
  columns: string[];
  /** Milestones by id, `none` for a card in none: a card in any of them. */
  milestones: string[];
  statuses: CardStatus[];
}

export const NO_FILTERS: BoardFilters = {
  tags: [],
  columns: [],
  milestones: [],
  statuses: [],
};

/** The milestone filter's value for a work item in no milestone. */
export const NO_MILESTONE = 'none';

/** Whether the card passes every filter but the columns'. */
export function passes(
  item: Pick<BoardWorkItem, 'tagIds' | 'milestoneId'>,
  status: CardStatus,
  filters: BoardFilters,
): boolean {
  const {tags, milestones, statuses} = filters;
  if (tags.length > 0 && !item.tagIds.some(t => tags.includes(t))) {
    return false;
  }
  if (
    milestones.length > 0 &&
    !milestones.includes(item.milestoneId ?? NO_MILESTONE)
  ) {
    return false;
  }
  return statuses.length === 0 || statuses.includes(status);
}

/** The columns that show: those the Columns filter picks, or all. */
export function shownColumns<C extends Pick<Column, 'id'>>(
  columns: readonly C[],
  filters: Pick<BoardFilters, 'columns'>,
): C[] {
  return filters.columns.length === 0
    ? [...columns]
    : columns.filter(c => filters.columns.includes(c.id));
}
