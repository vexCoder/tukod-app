// The board as the person sees it: each column's cards, who works each
// column, what a refused move says, and which cards the window bar's
// filters leave. The person can drag any card to any column; the
// workflow's Before item moved chains say which would refuse it.
import type {BoardWorkItem, Column, Workflow} from '@/lib/api';
import type {LineTone, OneLine} from './one-line';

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

/**
 * Who works each column, by its id: the named agent a Send tells when a
 * work item moves into it ([On item moved] → [Column is: moving to it] →
 * … → [Send]). The first such Send's agent, if there are several. A column
 * no Send follows into isn't in it: its items wait for the person.
 */
export function workersOf(
  board: Pick<Workflow, 'agents' | 'nodes' | 'wires'>,
): Map<string, string> {
  const workers = new Map<string, string>();
  const nodes = new Map(board.nodes.map(n => [n.id, n]));
  const after = (id: string, port?: string) =>
    board.wires
      .filter(
        w => w.fromNodeId === id && (port === undefined || w.fromPort === port),
      )
      .map(w => w.toNodeId);
  for (const event of board.nodes.filter(n => n.type === 'item_moved')) {
    // Each node with the column the item is moving into, once a Column is says.
    const queue: Array<[string, string | null]> = after(event.id).map(id => [
      id,
      null,
    ]);
    const seen = new Set<string>();
    while (queue.length > 0) {
      const [id, into] = queue.shift()!;
      if (seen.has(`${id}:${into}`)) continue;
      seen.add(`${id}:${into}`);
      const node = nodes.get(id);
      if (!node) continue;
      const {columnId, which, agentId} = node.config;
      if (
        node.type === 'column_is' &&
        which === 'to' &&
        typeof columnId === 'string'
      ) {
        for (const next of after(id, 'true')) queue.push([next, columnId]);
        for (const next of after(id, 'false')) queue.push([next, into]);
        continue;
      }
      if (node.type === 'send' && into !== null && !workers.has(into)) {
        const agent = board.agents.find(a => a.id === agentId);
        if (agent) workers.set(into, agent.name);
      }
      for (const next of after(id)) queue.push([next, into]);
    }
  }
  return workers;
}

/** What a refused move says: on the column while dragging, on its card, and in the toast. */
export interface RefusalWords {
  /** Under the column's cards while the card is dragged over the board. */
  chip: string;
  /** The card's event line once it snapped back. */
  line: string;
  /** The toast over the board. */
  toast: string;
}

/**
 * A refused move in words, from the reason its workflow gave, like
 * `3 at a time` for W4 into In progress.
 */
export function refusalWords(
  number: number,
  column: string,
  reason: string,
): RefusalWords {
  const said = reason.trim();
  return {
    chip: `Won’t take W${number}: ${said}`,
    line: `Move to ${column} refused: ${said}`,
    toast: `W${number} can’t move to ${column}: ${/[.!?]$/.test(said) ? said : `${said}.`}`,
  };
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
