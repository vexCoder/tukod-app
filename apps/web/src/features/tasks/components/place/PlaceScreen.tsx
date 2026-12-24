import {Link, useNavigate} from '@tanstack/react-router';
import {
  BackButton,
  EmptyLayout,
  EmptyState,
  type ScopePlace,
  SplitLayout,
  TaggedText,
} from '@tukod/ui';
import {FileQuestion, SquareKanban} from 'lucide-react';
import {type ReactNode, useEffect, useState} from 'react';
import {ScreenBar} from '@/components/layout/bar-slots';
import type {Task} from '@/lib/api';
import {useWatchBoard} from '../../api/board';
import {useTask, useUpdateTask} from '../../api/tasks';
import {lockedBy, ReadOnly, useReadOnly} from '../../hooks/read-only';
import {changedPlace, numberNow} from '../../utils/task/scope';
import {EditInPlace, OneEditAtATime} from '../EditInPlace';
import {TaskBanner} from '../TaskBanner';
import {TaskTags} from '../TaskTags';
import {NewPlace} from './NewPlace';
import {PlaceProperties} from './PlaceProperties';

/**
 * The page of one place a task changes: the folder or file, what changes
 * there and what to know of it, each edited in place, beside its app and how
 * much could break. `new` is one to add.
 */
export function PlaceScreen({
  projectId,
  taskId,
  place,
}: {
  projectId: string;
  taskId: string;
  /** Its number in the task's scope, from 1. */
  place: number | 'new';
}) {
  useWatchBoard(projectId);
  const {data: task} = useTask(taskId);
  return (
    <>
      <ScreenBar>
        <BackButton
          to={task?.key ?? 'Task'}
          render={
            <Link
              to="/projects/$projectId/tasks/$taskId"
              params={{projectId, taskId}}
              search={{tab: 'scope'}}
            />
          }
        />
      </ScreenBar>
      {task === null ? (
        <EmptyLayout>
          <EmptyState icon={SquareKanban} title="This task is gone">
            It was removed, or its link is from somewhere else.
          </EmptyState>
        </EmptyLayout>
      ) : (
        <TaskTags projectId={projectId} taskId={taskId}>
          <ReadOnly value={lockedBy(task)}>
            {place !== 'new' ? (
              <Numbered task={task} number={place} />
            ) : lockedBy(task) === null ? (
              <NewPlace task={task} />
            ) : (
              <NoPlace task={task} />
            )}
          </ReadOnly>
        </TaskTags>
      )}
    </>
  );
}

function NoPlace({task}: {task: Task}) {
  return (
    <EmptyLayout>
      <EmptyState
        icon={FileQuestion}
        title={`${task.key}’s scope has no such place`}
      >
        It was removed, or its link is from somewhere else.
      </EmptyState>
    </EmptyLayout>
  );
}

/** The place of that number, followed to its new one when the scope's order changes. */
function Numbered({task, number}: {task: Task; number: number}) {
  const navigate = useNavigate();
  const [shown, setShown] = useState({number, place: task.scope[number - 1]});
  // Another number in the address: another place.
  const last = shown.number === number ? shown.place : undefined;
  const now = numberNow(task.scope, number, last);
  const place = task.scope[now - 1];
  if (shown.number !== number || shown.place !== place) {
    setShown({number, place});
  }
  const {id: taskId, projectId} = task;
  useEffect(() => {
    if (now === number) return;
    void navigate({
      to: '/projects/$projectId/tasks/$taskId/scope/$place',
      params: {projectId, taskId, place: now},
      replace: true,
    });
  }, [navigate, projectId, taskId, now, number]);
  if (place === undefined) return <NoPlace task={task} />;
  return (
    <PlacePage
      key={`${place.scope} ${place.module}`}
      task={task}
      number={now}
      place={place}
    />
  );
}

function PlacePage({
  task,
  number,
  place,
}: {
  task: Task;
  number: number;
  place: ScopePlace;
}) {
  const update = useUpdateTask(task);
  const change = (changes: Partial<ScopePlace>) =>
    update.mutateAsync({
      id: task.id,
      scope: changedPlace(task.scope, number, changes).scope,
    });
  return (
    <OneEditAtATime>
      <SplitLayout
        banner={<TaskBanner task={task} className="px-56" />}
        label={place.module}
        side={<PlaceProperties task={task} place={place} onChange={change} />}
      >
        <EditInPlace
          label="Module"
          kind="code"
          value={place.module}
          placeholder="Folder or file"
          required="It needs a folder or a file."
          onSave={module => change({module})}
        >
          <h1 className="font-mono text-title font-semibold wrap-anywhere text-fg select-text">
            {place.module}
          </h1>
        </EditInPlace>
        <Said title="Changes">
          <EditInPlace
            label="Changes"
            kind="lines"
            value={place.changes}
            placeholder="What changes there"
            required="It needs what changes there."
            onSave={changes => change({changes})}
          >
            <Words>{place.changes}</Words>
          </EditInPlace>
        </Said>
        <Notes place={place} onSave={notes => change({notes})} />
      </SplitLayout>
    </OneEditAtATime>
  );
}

function Notes({
  place: {notes},
  onSave,
}: {
  place: ScopePlace;
  onSave: (notes: string) => Promise<unknown>;
}) {
  if (useReadOnly() && notes === '') return null;
  return (
    <Said title="Notes">
      <EditInPlace
        label="Notes"
        kind="lines"
        value={notes}
        placeholder="What could break, or is good to know"
        onSave={onSave}
      >
        <Words>{notes}</Words>
      </EditInPlace>
    </Said>
  );
}

function Said({title, children}: {title: string; children: ReactNode}) {
  return (
    <section aria-label={title} className="flex flex-col gap-6">
      <h2 className="text-body font-semibold text-fg-soft">{title}</h2>
      {children}
    </section>
  );
}

function Words({children}: {children: string}) {
  return (
    <p className="text-body leading-22 whitespace-pre-wrap text-fg-soft select-text">
      <TaggedText text={children} />
    </p>
  );
}
