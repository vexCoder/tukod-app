// What tasks have to do with each other: tags of them, and what one needs
// done first.
import type {TaggedTask} from '@tukod/ui';
import type {BoardTask, Column, Task} from '@/lib/api';

type Placed = Pick<Task, 'key' | 'title' | 'columnId'>;
type Colored = Pick<Column, 'id' | 'name' | 'color'>;

/** The task as a tag of it shows: in its column's colour, gray in none. */
export function asTag(
  {key, title, columnId}: Placed,
  columns: readonly Colored[],
): TaggedTask {
  const column = columns.find(c => c.id === columnId);
  return {key, title, color: column?.color ?? 'gray'};
}

/** Work on it isn't over. */
const isOpen = ({status}: Pick<Task, 'status'>) =>
  status === 'planning' || status === 'in_progress';

/** The tasks that can be tagged, open ones first and the newest of each first: all but this one. */
export function taggable(
  tasks: readonly Task[],
  columns: readonly Colored[],
  taskId?: string,
): TaggedTask[] {
  return tasks
    .filter(({id}) => id !== taskId)
    .toSorted(
      (a, b) => Number(isOpen(b)) - Number(isOpen(a)) || b.number - a.number,
    )
    .map(task => asTag(task, columns));
}

/**
 * What to say of a task that just started though it needs others first:
 * `TUK-14 needs TUK-9 done first, and it isn’t yet.` `null` when it was
 * started already, or nothing it needs is left.
 */
export function startedEarly(
  task: Pick<BoardTask, 'key' | 'status' | 'needs'>,
  to: Pick<Column, 'category'> | undefined,
  tasks: ReadonlyArray<Pick<Task, 'id' | 'key' | 'status'>>,
): string | null {
  if (task.status !== 'planning' || to?.category !== 'started') return null;
  const left = task.needs.flatMap(id =>
    tasks.filter(other => other.id === id && isOpen(other)),
  );
  if (left.length === 0) return null;
  const keys = left.map(({key}) => key);
  const names =
    keys.length === 1
      ? keys[0]
      : `${keys.slice(0, -1).join(', ')} and ${keys.at(-1)}`;
  return `${task.key} needs ${names} done first, and ${keys.length === 1 ? 'it isn’t' : 'they aren’t'} yet.`;
}
