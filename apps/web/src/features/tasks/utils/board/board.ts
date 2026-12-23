// The project's board as the person sees it: each column's cards,
// what a card says and does, what a
// refused move says, and which cards the window bar's filters leave.
import type {BoardTask, Column, Task, TaskAgent, Workflow} from '@/lib/api';
import type {BoardFilters, CardStatus} from '@/stores/task-filters';

/** Each column's cards, by task id, in the tasks' order. */
export function cardsByColumn(
  columns: readonly Column[],
  tasks: ReadonlyArray<Pick<BoardTask, 'id' | 'columnId'>>,
): Record<string, string[]> {
  return Object.fromEntries(
    columns.map(column => [
      column.id,
      tasks.filter(t => t.columnId === column.id).map(t => t.id),
    ]),
  );
}

/** A column's tasks in the list. */
export interface TaskGroup {
  column: Column;
  tasks: BoardTask[];
}

/** The tasks by column, in the columns' order, leaving out a column with none. */
export function tasksByColumn(
  columns: readonly Column[],
  tasks: readonly BoardTask[],
): TaskGroup[] {
  return columns
    .map(column => ({
      column,
      tasks: tasks.filter(task => task.columnId === column.id),
    }))
    .filter(group => group.tasks.length > 0);
}

/** The archived tasks the list shows under its columns, the newest first: none while only some columns or statuses are picked. */
export function archivedTasks(
  tasks: readonly BoardTask[],
  filters: BoardFilters,
): BoardTask[] {
  if (filters.columns.length > 0) return [];
  return tasks
    .filter(task => task.archivedAt !== null && passes(task, filters))
    .sort(
      (a, b) => (b.archivedAt?.getTime() ?? 0) - (a.archivedAt?.getTime() ?? 0),
    );
}

/** How many of the tasks are still to do: neither in a done column, cancelled nor archived. */
export function openTasks(
  columns: ReadonlyArray<Pick<Column, 'id' | 'category'>>,
  tasks: ReadonlyArray<Pick<Task, 'columnId' | 'cancelledAt' | 'archivedAt'>>,
): number {
  const done = columns.filter(c => c.category === 'done').map(c => c.id);
  return tasks.filter(
    task =>
      task.cancelledAt === null &&
      task.archivedAt === null &&
      !(task.columnId !== null && done.includes(task.columnId)),
  ).length;
}

/** When the task last changed: itself, what its agents do, or what it waits on. */
export function changedAt(
  task: Pick<BoardTask, 'updatedAt' | 'sessions' | 'attention'>,
): Date {
  return new Date(
    Math.max(
      task.updatedAt.getTime(),
      ...task.sessions.map(session => session.updatedAt.getTime()),
      task.attention?.at.getTime() ?? 0,
    ),
  );
}

/** The column new tasks go in: the first not started. */
export function firstColumn<C extends Pick<Column, 'category'>>(
  columns: readonly C[],
): C | undefined {
  return columns.find(c => c.category === 'unstarted') ?? columns[0];
}

/** What a refused move says: on the column while dragging, on its card, and in the toast. */
export interface RefusalWords {
  /** Under the column's cards while the card is dragged over the board. */
  chip: string;
  /** The card's line once it snapped back. */
  line: string;
  /** The toast over the board. */
  toast: string;
}

/**
 * A refused move in words, from the reason its workflow gave, like
 * `3 at a time` for TUK-4 into In progress.
 */
export function refusalWords(
  key: string,
  column: string,
  reason: string,
): RefusalWords {
  const said = reason.trim();
  return {
    chip: `Won’t take ${key}: ${said}`,
    line: `Move to ${column} refused: ${said}`,
    toast: `${key} can’t move to ${column}: ${/[.!?]$/.test(said) ? said : `${said}.`}`,
  };
}

/** What a card's one line is about, for its icon. */
export type LineAbout =
  | 'question'
  | 'permission'
  | 'refused'
  | 'stopped'
  /** Being archived or deleted, or that failed. */
  | 'going'
  | 'not_gone'
  | 'working';

/** A card's one line: what failed, what waits on the person, or what is being done. */
export interface CardLine {
  tone: 'failed' | 'needs-you' | 'working' | 'quiet';
  about: LineAbout;
  /** Whose it is, like `W2`, in mono before it. */
  of?: string;
  text: string;
  /** Which line it is: a new one rolls in over the old. */
  id: string;
  /** The agent it is about, to stop or continue at its end. */
  agent?: TaskAgent;
}

/** A move of the task just refused, in its line's words. */
export interface Refused {
  text: string;
  /** Which refusal it is: a new one shakes the card again. */
  id: string;
}

type Working = Pick<
  BoardTask,
  'agents' | 'heldSends' | 'workItems' | 'attention' | 'cleaning'
>;

/** One of the task's agents is on a turn now. */
export function isWorking(task: Pick<BoardTask, 'sessions'>): boolean {
  return task.sessions.some(s => s.status === 'working');
}

/** The names of the agents on a turn for the task now, once each. */
export function workingNames(
  task: Pick<BoardTask, 'sessions'>,
  agents: ReadonlyArray<Pick<Workflow['agents'][number], 'id' | 'name'>>,
): string[] {
  const names = task.sessions
    .filter(s => s.status === 'working')
    .map(s => agents.find(a => a.id === s.agentId)?.name ?? 'An agent');
  return [...new Set(names)];
}

/**
 * What a task's card says: a move just refused first, then that it is being
 * archived or deleted, or couldn't be, then what waits on the person or stopped, then the work item being done or who works. `null`
 * for nothing.
 */
export function cardLineOf(
  task: Working,
  refused: Refused | null = null,
): CardLine | null {
  if (refused) {
    return {tone: 'failed', about: 'refused', ...refused};
  }
  const {attention, cleaning} = task;
  if (cleaning) {
    const deletes = cleaning.kind === 'delete';
    return cleaning.error === null
      ? {
          tone: 'quiet',
          about: 'going',
          text: deletes ? 'Deleting' : 'Archiving',
          id: `going-${cleaning.kind}`,
        }
      : {
          tone: 'failed',
          about: 'not_gone',
          text: `${deletes ? 'Not deleted' : 'Not archived'}: ${cleaning.error}`,
          id: `not-gone-${cleaning.kind}`,
        };
  }
  if (attention) {
    const id = `${attention.kind}-${attention.at.getTime()}`;
    if (attention.kind === 'stopped') {
      const held = task.heldSends.find(h => h.why !== 'waits');
      const agent = task.agents.find(
        a => a.id === held?.agentId && a.canContinue,
      );
      return {
        tone: held?.why === 'failed' ? 'failed' : 'quiet',
        about: 'stopped',
        text: attention.message,
        id,
        ...(agent && {agent}),
      };
    }
    return attention.kind === 'refused'
      ? {tone: 'failed', about: 'refused', text: attention.message, id}
      : {
          tone: 'needs-you',
          about: attention.kind,
          text: `Needs you: ${attention.message}`,
          id,
        };
  }
  const agent = task.agents.find(a => a.running);
  if (agent === undefined) return null;
  const item = task.workItems.find(i => i.status === 'active');
  return item
    ? {
        tone: 'working',
        about: 'working',
        of: `W${item.number}`,
        text: item.title,
        id: `item-${item.number}`,
        agent,
      }
    : {
        tone: 'working',
        about: 'working',
        text: `${agent.name} is working`,
        id: `works-${agent.id}`,
        agent,
      };
}

/** How many of the task's work items are done. `undefined` with none. */
export function itemsDone(
  task: Pick<BoardTask, 'workItems'>,
): {done: number; total: number} | undefined {
  const total = task.workItems.length;
  if (total === 0) return undefined;
  return {
    done: task.workItems.filter(i => i.status === 'done').length,
    total,
  };
}

/** Each of them, in the order they are offered. */
export const CARD_STATUSES: ReadonlyArray<{value: CardStatus; label: string}> =
  [
    {value: 'working', label: 'Working'},
    {value: 'waiting', label: 'Waiting'},
    {value: 'paused', label: 'Paused'},
    {value: 'idle', label: 'Idle'},
    {value: 'cancelled', label: 'Cancelled'},
  ];

/** Whether the task is closed, else what it is doing: waiting on the person first. */
export function cardStatusOf(
  task: Pick<BoardTask, 'state' | 'attention' | 'cancelledAt' | 'archivedAt'>,
): CardStatus {
  if (task.archivedAt !== null) return 'archived';
  if (task.cancelledAt !== null) return 'cancelled';
  // A question in its plan needs the person, though no agent of its waits.
  return task.attention?.kind === 'question' ? 'waiting' : task.state;
}

/** The task's status in a word, like `Paused`. */
export function statusWord(task: Parameters<typeof cardStatusOf>[0]): string {
  const status = cardStatusOf(task);
  // It isn't offered as a filter: the list has them under Archived.
  if (status === 'archived') return 'Archived';
  return CARD_STATUSES.find(s => s.value === status)!.label;
}

/**
 * Whether the card passes every filter but the columns'. A cancelled task
 * shows only when Cancelled is picked.
 */
export function passes(
  task: Parameters<typeof cardStatusOf>[0] & Pick<Task, 'type'>,
  {types, statuses}: BoardFilters,
): boolean {
  const status = cardStatusOf(task);
  if (types.length > 0 && !types.includes(task.type)) return false;
  return statuses.length === 0
    ? status !== 'cancelled'
    : statuses.includes(status);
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

/** The key the project's next task gets: one past its highest number, like TUK-13. */
export function nextKey(
  projectKey: string,
  tasks: ReadonlyArray<Pick<Task, 'number'>>,
): string {
  return `${projectKey}-${Math.max(0, ...tasks.map(t => t.number)) + 1}`;
}

/** The tasks that came, went or say something else than before, by id. */
export function changedTasks(
  before: readonly BoardTask[] | undefined,
  after: readonly BoardTask[],
): string[] {
  const was = new Map((before ?? []).map(t => [t.id, JSON.stringify(t)]));
  const changed = after
    .filter(t => was.get(t.id) !== JSON.stringify(t))
    .map(t => t.id);
  const now = new Set(after.map(t => t.id));
  return [...changed, ...[...was.keys()].filter(id => !now.has(id))];
}
