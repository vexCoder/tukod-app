import {Link} from '@tanstack/react-router';
import {ListRow, RowMeta} from '@tukod/ui';
import {FlaskConical, ListChecks} from 'lucide-react';
import type {BoardTask} from '@/lib/api';
import {ageOf} from '@/utils/age';
import {
  cardLineOf,
  changedAt,
  itemsDone,
  type Refused,
} from '../../utils/board/board';
import {TaskLine} from '../board/TaskLine';

export interface TaskRowProps {
  task: BoardTask;
  now: Date;
  /** A move of it the workflow just refused: its words lead the line. */
  refused?: Refused | null;
  /** What couldn't be done with it, in its line's place. */
  error?: string | null;
}

/**
 * A task in the list, opening its page: its key, its title, the line its
 * card has, how many of its work items are done and its tests passed, its
 * type, and when it last changed. A cancelled or approved one is faint.
 */
export function TaskRow({
  task,
  now,
  refused = null,
  error = null,
}: TaskRowProps) {
  const line = cardLineOf(task, refused);
  const items = itemsDone(task);
  const {tests} = task;
  const age = ageOf(changedAt(task), now);
  return (
    <ListRow
      glideId={`task-row-${task.id}`}
      id={task.key}
      title={task.title}
      muted={task.cancelledAt !== null || task.approvedAt !== null}
      line={
        error ? (
          <span role="alert" className="truncate text-small text-failed">
            {error}
          </span>
        ) : (
          line && <TaskLine line={line} />
        )
      }
      meta={
        <>
          <RowMeta
            icon={ListChecks}
            width={52}
            align="start"
            label="work items done"
          >
            {items && `${items.done}/${items.total}`}
          </RowMeta>
          <RowMeta
            icon={FlaskConical}
            width={52}
            align="start"
            label="tests passed"
          >
            {tests.total > 0 ? `${tests.passed}/${tests.total}` : null}
          </RowMeta>
          <RowMeta width={52} align="start" mono>
            {task.type}
          </RowMeta>
          <RowMeta width={56} label={age === 'now' ? undefined : 'ago'}>
            {age}
          </RowMeta>
        </>
      }
      render={
        <Link
          to="/projects/$projectId/tasks/$taskId"
          params={{projectId: task.projectId, taskId: task.id}}
        />
      }
    />
  );
}
