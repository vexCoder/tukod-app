import {Link} from '@tanstack/react-router';
import {
  ContextMenu,
  EventLine,
  ListRow,
  MoreMenu,
  RowAction,
  RowMeta,
  Status,
} from '@tukod/ui';
import {
  CircleCheck,
  CircleHelp,
  ListChecks,
  type LucideIcon,
  RotateCcw,
  TriangleAlert,
} from 'lucide-react';
import {useMemo} from 'react';
import {useSessionFeed} from '@/api/sessions';
import {useReport} from '@/hooks/use-reports';
import type {Task} from '@/lib/api';
import {ageOf, spanOf} from '@/utils/age';
import {feedOf} from '@/utils/session-feed/feed';
import {lineOf} from '@/utils/session-feed/line';
import {lineIcon} from '@/utils/session-feed/line-icons';
import {useTaskProgress} from '../../api/tasks';
import {useTaskActions} from '../../hooks/use-task-actions';
import {type TaskLine, taskLine} from '../../utils/list/line';
import {
  firstFailure,
  lastChange,
  type Progress,
  progressOf,
  watchedSession,
} from '../../utils/list/progress';
import {pageOf} from '../../utils/list/status';

/** What a task's row shows beyond the task itself, once it is in. */
export interface TaskInfo {
  progress: Progress | null;
  line: TaskLine | null;
  /** When anything about it last changed. */
  at: Date;
}

/**
 * Watches one task for its row: its work items, questions and, while one of
 * its agents is busy, that agent's session. It shows nothing itself.
 */
export function TaskWatch({
  task,
  onReport,
}: {
  task: Task;
  onReport: (id: string, info: TaskInfo) => void;
}) {
  const {items, columns, questions} = useTaskProgress(task);
  const watched = items ? watchedSession(items) : null;
  const feed = useSessionFeed(watched?.sessionId ?? null);
  const sessionLine = useMemo(
    () => lineOf(feedOf(feed.events, feed.draft), feed.status),
    [feed.events, feed.draft, feed.status],
  );
  const progress = items && columns ? progressOf(items, columns) : null;
  useReport(onReport, task.id, {
    progress,
    line:
      items && questions
        ? taskLine({
            watched,
            sessionLine,
            failure: firstFailure(items),
            questions,
            awaitingOk: progress?.awaitingOk ?? 0,
          })
        : null,
    at: lastChange(task, items ?? [], questions ?? []),
  });
  return null;
}

export interface TaskRowProps {
  task: Task;
  info: TaskInfo | undefined;
  now: Date;
}

/**
 * A task in the Tasks list: its status, key, title, line, work items done,
 * type and age, and its menu, from `…` while hovered or a right-click. A
 * cancelled task's row is muted, says when it was cancelled, and always
 * shows Restore where its work items would be.
 */
export function TaskRow({task, info, now}: TaskRowProps) {
  const actions = useTaskActions(task);
  const cancelled = task.cancelledAt;
  const progress = info?.progress;
  const line = info?.line;
  const params = {projectId: task.projectId, taskId: task.id};
  return (
    <>
      <ContextMenu actions={actions.items}>
        <ListRow
          glideId={`task-${task.id}`}
          icon={<Status status={task.status} iconOnly />}
          id={task.key}
          title={task.title}
          muted={cancelled !== null}
          render={
            pageOf(task) === 'plan' ? (
              <Link
                to="/projects/$projectId/tasks/$taskId/plan"
                params={params}
              />
            ) : (
              <Link
                to="/projects/$projectId/tasks/$taskId/board"
                params={params}
              />
            )
          }
          line={
            cancelled !== null ? (
              <span className="truncate text-small text-faint">
                Cancelled {spanOf(cancelled, now)} ago · its worktree and branch
                are kept
              </span>
            ) : (
              line && (
                // A working line shimmers while its agent works (React Bits' Shiny
                // Text, in EventLine).
                <EventLine
                  tone={line.tone}
                  icon={iconOf(line)}
                  {...(line.of !== undefined && {of: line.of})}
                  {...(line.code !== undefined && {code: line.code})}
                  id={line.id}
                >
                  {line.text}
                </EventLine>
              )
            )
          }
          meta={
            <>
              {cancelled === null && (
                <RowMeta
                  width={48}
                  icon={ListChecks}
                  done={Boolean(progress) && progress?.done === progress?.total}
                  label="work items"
                >
                  {progress && progress.total > 0
                    ? `${progress.done}/${progress.total}`
                    : null}
                </RowMeta>
              )}
              <RowMeta width={40} mono>
                {task.type}
              </RowMeta>
              <RowMeta width={28}>
                {ageOf(info?.at ?? task.updatedAt, now)}
              </RowMeta>
            </>
          }
          {...(cancelled !== null && {
            action: (
              <RowAction icon={RotateCcw} width={76} onClick={actions.restore}>
                Restore
              </RowAction>
            ),
          })}
          actions={
            <MoreMenu label={`${task.key}'s actions`} actions={actions.items} />
          }
        />
      </ContextMenu>
      {actions.dialogs}
    </>
  );
}

function iconOf(line: TaskLine): LucideIcon | undefined {
  switch (line.mark) {
    case 'question':
      return CircleHelp;
    case 'approve':
      return CircleCheck;
    case 'waiting':
      return TriangleAlert;
    default:
      return lineIcon(line.mark, line.tone);
  }
}
