import {Link} from '@tanstack/react-router';
import {type TaggedTask, TaskTagsProvider} from '@tukod/ui';
import {type ReactNode, useCallback, useMemo} from 'react';
import {useTasks} from '@/api/tasks';
import {useBoardIfRead} from '../api/board';
import {taggable} from '../utils/task/links';

/**
 * Around what tags the project's tasks: a `#` in its fields lists them, and
 * tags in its texts open their pages. A task's own page leaves itself out.
 */
export function TaskTags({
  projectId,
  taskId,
  children,
}: {
  projectId: string;
  taskId?: string;
  children: ReactNode;
}) {
  const {data: tasks} = useTasks(projectId);
  const {data: board} = useBoardIfRead(projectId);
  const columns = board?.columns;
  const tagged = useMemo(
    () => taggable(tasks, columns ?? [], taskId),
    [tasks, columns, taskId],
  );
  const linkTo = useCallback(
    ({key}: TaggedTask) => {
      const id = tasks.find(task => task.key === key)?.id ?? '';
      return (
        <Link
          to="/projects/$projectId/tasks/$taskId"
          params={{projectId, taskId: id}}
        />
      );
    },
    [tasks, projectId],
  );
  return (
    <TaskTagsProvider tasks={tagged} linkTo={linkTo}>
      {children}
    </TaskTagsProvider>
  );
}
