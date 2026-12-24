import {Link} from '@tanstack/react-router';
import {
  BackButton,
  EmptyLayout,
  EmptyState,
  type ScopePlace,
  SplitLayout,
  TaggedText,
} from '@tukod/ui';
import {FileQuestion, SquareKanban} from 'lucide-react';
import type {ReactNode} from 'react';
import {ScreenBar} from '@/components/layout/bar-slots';
import type {Task} from '@/lib/api';
import {useWatchBoard} from '../../api/board';
import {useTask, useUpdateTask} from '../../api/tasks';
import {lockedBy, ReadOnly, useReadOnly} from '../../hooks/read-only';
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
  /** Its number, like 2 for S2. */
  place: number | 'new';
}) {
  useWatchBoard(projectId);
  const {data: task} = useTask(taskId);
  // A task that can only be read takes no new one.
  const which =
    place === 'new'
      ? task && lockedBy(task) === null
        ? place
        : undefined
      : task?.scope.find(row => row.number === place);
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
            {which === undefined ? (
              <NoPlace task={task} place={place} />
            ) : which === 'new' ? (
              <NewPlace task={task} />
            ) : (
              <PlacePage key={which.number} task={task} place={which} />
            )}
          </ReadOnly>
        </TaskTags>
      )}
    </>
  );
}

function NoPlace({task, place}: {task: Task; place: number | 'new'}) {
  return (
    <EmptyLayout>
      <EmptyState
        icon={FileQuestion}
        title={
          place === 'new'
            ? `Nothing can be added to ${task.key}`
            : `${task.key} has no S${place}`
        }
      >
        {place === 'new'
          ? 'It can only be read.'
          : 'It was removed, or its link is from somewhere else.'}
      </EmptyState>
    </EmptyLayout>
  );
}

function PlacePage({task, place}: {task: Task; place: ScopePlace}) {
  const update = useUpdateTask(task);
  const change = (changes: Partial<ScopePlace>) =>
    update.mutateAsync({
      id: task.id,
      scope: task.scope.map(row =>
        row.number === place.number ? {...row, ...changes} : row,
      ),
    });
  return (
    <OneEditAtATime>
      <SplitLayout
        banner={<TaskBanner task={task} className="px-56" />}
        label={`S${place.number} ${place.module}`}
        side={<PlaceProperties task={task} place={place} onChange={change} />}
      >
        <header className="flex flex-col gap-10">
          <p className="font-mono text-small text-faint select-text">
            {`${task.key}-S${place.number}`}
          </p>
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
        </header>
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
