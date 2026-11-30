import {Link} from '@tanstack/react-router';
import {EventLine, ListRow, RowMeta, Status} from '@tukod/ui';
import {
  CircleCheck,
  CircleHelp,
  ListChecks,
  type LucideIcon,
  TriangleAlert,
} from 'lucide-react';
import {useMemo} from 'react';
import {useSessionFeed} from '@/features/chats/api/chats';
import {feedOf} from '@/features/chats/utils/feed';
import {lineOf} from '@/features/chats/utils/line';
import {lineIcon} from '@/features/chats/utils/line-icons';
import type {Task} from '@/lib/api';
import {useTaskProgress} from '../api/tasks';
import {useReport} from '../hooks/use-reports';
import {ageOf} from '../utils/age';
import {type TaskLine, taskLine} from '../utils/line';
import {
  lastChange,
  type Progress,
  progressOf,
  watchedSession,
} from '../utils/progress';
import {pageOf} from '../utils/status';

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

/** A task in the Tasks list: its status, key, title, line, work items done, type and age. */
export function TaskRow({task, info, now}: TaskRowProps) {
  const progress = info?.progress;
  const line = info?.line;
  const params = {projectId: task.projectId, taskId: task.id};
  return (
    <ListRow
      glideId={`task-${task.id}`}
      icon={<Status status={task.status} iconOnly />}
      id={task.key}
      title={task.title}
      render={
        pageOf(task) === 'plan' ? (
          <Link to="/projects/$projectId/tasks/$taskId/plan" params={params} />
        ) : (
          <Link to="/projects/$projectId/tasks/$taskId/board" params={params} />
        )
      }
      line={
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
      }
      meta={
        <>
          <span className="flex w-48 justify-end">
            {progress && progress.total > 0 && (
              <RowMeta
                icon={ListChecks}
                done={progress.done === progress.total}
                label="work items"
              >
                {`${progress.done}/${progress.total}`}
              </RowMeta>
            )}
          </span>
          <span className="flex w-40 justify-end">
            <RowMeta mono>{task.type}</RowMeta>
          </span>
          <span className="flex w-28 justify-end">
            <RowMeta>{ageOf(info?.at ?? task.updatedAt, now)}</RowMeta>
          </span>
        </>
      }
    />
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
