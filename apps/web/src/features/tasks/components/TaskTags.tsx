import {Link} from '@tanstack/react-router';
import {
  Icon,
  ImpactMark,
  type TaggedPart,
  TaskTagsProvider,
  WorkItemMark,
} from '@tukod/ui';
import {
  CircleCheck,
  CircleHelp,
  MessageSquare,
  Milestone,
  Target,
} from 'lucide-react';
import {type ReactNode, useCallback, useMemo} from 'react';
import {useTasks} from '@/api/tasks';
import {useAsks} from '@/stores/asks';
import {useBoardIfRead} from '../api/board';
import {usePlanIfRead} from '../api/plan';
import {taggable} from '../utils/task/links';
import {type PartState, partsOf, placeOf} from '../utils/task/parts';

/** What a part shows before its number, as it does on the task's page. */
function markOf(state: PartState): ReactNode {
  switch (state.kind) {
    case 'place':
      return <ImpactMark impact={state.impact} decorative />;
    case 'question':
      return state.answered ? (
        <Icon icon={CircleCheck} className="text-done" />
      ) : (
        <Icon icon={CircleHelp} className="text-needs-you" />
      );
    case 'goal':
      return <Icon icon={Target} className="text-muted" />;
    case 'item':
      return <WorkItemMark status={state.status} size={14} />;
    case 'milestone':
      return <Icon icon={Milestone} className="text-muted" />;
    case 'comment':
      return (
        <Icon
          icon={MessageSquare}
          className={state.done ? 'text-done' : 'text-muted'}
        />
      );
  }
}

/** Opens a task's page, or the part of it that `part` names, like Q2. */
function TagLink({
  projectId,
  taskId,
  part,
  ...rest
}: {
  projectId: string;
  taskId: string;
  part?: string | undefined;
}) {
  const ask = useAsks(s => s.ask);
  const params = {projectId, taskId};
  if (part === undefined) {
    return (
      <Link to="/projects/$projectId/tasks/$taskId" params={params} {...rest} />
    );
  }
  const place = placeOf(part);
  if ('tab' in place) {
    return (
      <Link
        to="/projects/$projectId/tasks/$taskId"
        params={params}
        search={{tab: place.tab}}
        resetScroll={false}
        {...rest}
        onClick={() =>
          ask({what: 'show-part', of: taskId, id: part, text: part})
        }
      />
    );
  }
  if (place.page === 'changes') {
    return (
      <Link
        to="/projects/$projectId/tasks/$taskId/changes"
        params={params}
        resetScroll={false}
        {...rest}
        onClick={() =>
          ask({what: 'show-comment', of: taskId, id: part, text: part})
        }
      />
    );
  }
  return place.page === 'scope' ? (
    <Link
      to="/projects/$projectId/tasks/$taskId/scope/$place"
      params={{...params, place: place.number}}
      {...rest}
    />
  ) : (
    <Link
      to="/projects/$projectId/tasks/$taskId/items/$number"
      params={{...params, number: place.number}}
      {...rest}
    />
  );
}

/**
 * Around what tags the project's tasks: a `#` in its fields lists them, and
 * tags in its texts open their pages. On a task's own pages it lists that
 * task's parts first, like S1 and Q2, in place of the task.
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
  const own = tasks.find(({id}) => id === taskId);
  const plan = usePlanIfRead(taskId);
  const parts = useMemo(
    () =>
      own &&
      partsOf({scope: own.scope, ...plan}).map(
        ({state, ...part}): TaggedPart => ({
          ...part,
          mark: markOf(state),
          ...(state.kind === 'question' && !state.answered && {note: 'Open'}),
          ...(state.kind === 'comment' && state.done && {note: 'Done'}),
        }),
      ),
    [own, plan],
  );
  const of = useMemo(
    () => (own && parts ? {key: own.key, parts} : undefined),
    [own, parts],
  );
  const linkTo = useCallback(
    (key: string, part?: string) => (
      <TagLink
        projectId={projectId}
        taskId={tasks.find(task => task.key === key)?.id ?? ''}
        part={part}
      />
    ),
    [tasks, projectId],
  );
  return (
    <TaskTagsProvider tasks={tagged} own={of} linkTo={linkTo}>
      {children}
    </TaskTagsProvider>
  );
}
