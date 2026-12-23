import {Link} from '@tanstack/react-router';
import {ListRow, RowMeta, TextAction} from '@tukod/ui';
import {FlaskConical, ListChecks, RotateCcw} from 'lucide-react';
import type {BoardTask, Workflow} from '@/lib/api';
import {ageOf} from '@/utils/age';
import {
  cardLineOf,
  changedAt,
  itemsDone,
  type Refused,
} from '../../utils/board/board';
import {useCleanTask} from '../../api/tasks';
import {lockedBy} from '../../hooks/read-only';
import {useAgentSwitch} from '../../hooks/use-agent-switch';
import {TaskLine} from '../board/TaskLine';
import {TaskMenu} from '../board/TaskMenu';

export interface TaskRowProps {
  task: BoardTask;
  board: Workflow;
  now: Date;
  /** Moves it to this column, from its menu. */
  onMove: (to: string) => void;
  /** A move of it the workflow just refused: its words lead the line. */
  refused?: Refused | null;
  /** What couldn't be done with it, in its line's place. */
  error?: string | null;
}

/**
 * A task in the list, opening its page: its key, its title, the line its
 * card has, how many of its work items are done and its tests passed, its
 * type, and when it last changed; right-click for its menu. A cancelled or
 * archived one is faint, and so is one on its way there.
 */
export function TaskRow({
  task,
  board,
  now,
  onMove,
  refused = null,
  error = null,
}: TaskRowProps) {
  const {press, error: unswitched} = useAgentSwitch(task);
  const clean = useCleanTask(task);
  const {cleaning} = task;
  const wrong = error ?? unswitched;
  const line = cardLineOf(task, refused);
  const items = itemsDone(task);
  const {tests} = task;
  const age = ageOf(changedAt(task), now);
  return (
    <TaskMenu
      task={task}
      board={board}
      onMove={onMove}
      onPress={agent => void press(agent)}
    >
      <ListRow
        glideId={`task-row-${task.id}`}
        id={task.key}
        title={task.title}
        muted={lockedBy(task) !== null}
        line={
          wrong ? (
            <span role="alert" className="truncate text-small text-failed">
              {wrong}
            </span>
          ) : (
            line && <TaskLine line={line} />
          )
        }
        action={
          cleaning !== null &&
          cleaning.error !== null && (
            <TextAction
              kind="go"
              icon={RotateCcw}
              onClick={() => clean.mutateAsync(cleaning.kind).catch(() => {})}
            >
              Try again
            </TextAction>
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
    </TaskMenu>
  );
}
