import {Link} from '@tanstack/react-router';
import {
  BackButton,
  EmptyLayout,
  EmptyState,
  SplitLayout,
  StopBox,
} from '@tukod/ui';
import {FileX} from 'lucide-react';
import {useState} from 'react';
import {ScreenBar} from '@/components/layout/bar-slots';
import type {BoardTask, Task, Workflow} from '@/lib/api';
import {useAsked} from '@/stores/asks';
import {TASKS_PAGES, tasksPageOf, usePlaces} from '@/stores/places';
import {useBoard, useBoardTasks, useWatchBoard} from '../../api/board';
import {useCleanTask, useTask} from '../../api/tasks';
import {lockedBy, ReadOnly} from '../../hooks/read-only';
import {useSessionFeeds} from '../../hooks/use-session-feeds';
import type {QuestionUp} from '../../utils/task/questions';
import {OneEditAtATime} from '../EditInPlace';
import {TaskBanner} from '../TaskBanner';
import {TaskTags} from '../TaskTags';
import {Refusal} from './parts';
import {TaskActivity} from './TaskActivity';
import {TaskHead} from './TaskHead';
import {TaskPlan} from './TaskPlan';
import {TaskProperties} from './TaskProperties';

/**
 * A task's page: what it is, its plan part by part under tabs, and
 * everything said and done in it, with a box to comment; beside it, where it is and who works on it. A cancelled
 * or archived task can only be read, under its banner.
 */
export function TaskScreen({
  projectId,
  taskId,
}: {
  projectId: string;
  taskId: string;
}) {
  useWatchBoard(projectId);
  const {data: task} = useTask(taskId);
  const {data: board} = useBoard(projectId);
  const {data: tasks} = useBoardTasks(projectId);
  const onBoard = tasks.find(t => t.id === taskId);
  const from = usePlaces(s => tasksPageOf(s, projectId));
  return (
    <>
      <ScreenBar>
        <BackButton
          to={from === 'list' ? 'List' : 'Board'}
          render={<Link to={TASKS_PAGES[from]} params={{projectId}} />}
        />
      </ScreenBar>
      {!task || !onBoard ? (
        <EmptyLayout>
          <EmptyState icon={FileX} title="This task is gone">
            It was deleted, or its link is from somewhere else.
          </EmptyState>
        </EmptyLayout>
      ) : (
        <TaskTags projectId={projectId} taskId={taskId}>
          <TaskPage task={task} onBoard={onBoard} board={board} />
        </TaskTags>
      )}
    </>
  );
}

function TaskPage({
  task,
  onBoard,
  board,
}: {
  task: Task;
  onBoard: BoardTask;
  board: Workflow | null;
}) {
  const {feeds, listeners} = useSessionFeeds(onBoard.sessions.map(s => s.id));
  const locked = lockedBy(task);
  const [up, setUp] = useState<QuestionUp | null>(null);
  useAsked('answer', task.id, ({id}) => {
    if (id !== undefined) setUp({id, goTo: true});
  });
  return (
    <ReadOnly value={locked}>
      {listeners}
      <OneEditAtATime of={task.id}>
        <SplitLayout
          banner={<TaskBanner task={task} className="px-56" />}
          label={`${task.key} ${task.title}`}
          side={
            <TaskProperties
              key={task.id}
              task={onBoard}
              board={board}
              feeds={feeds}
            />
          }
        >
          <TaskHead task={task} />
          {locked === null && <HeldBack task={onBoard} />}
          <TaskPlan
            key={task.id}
            task={task}
            onBoard={onBoard}
            agents={board?.agents ?? []}
            onGoTo={({id}) => setUp({id, goTo: true})}
          />
          <TaskActivity
            task={onBoard}
            agents={board?.agents ?? []}
            feeds={feeds}
            up={up}
            onUp={setUp}
          />
        </SplitLayout>
      </OneEditAtATime>
    </ReadOnly>
  );
}

/** Why it couldn't be archived or deleted, with a way to try again; or why it didn't move. */
function HeldBack({task}: {task: BoardTask}) {
  const clean = useCleanTask(task);
  const {attention, cleaning} = task;
  return (
    <>
      {cleaning !== null && cleaning.error !== null && (
        <StopBox
          title={cleaning.kind === 'delete' ? 'Not deleted' : 'Not archived'}
          goLabel="Try again"
          onGo={() => clean.mutateAsync(cleaning.kind).catch(() => {})}
        >
          {cleaning.error}
        </StopBox>
      )}
      {attention?.kind === 'refused' && <Refusal>{attention.message}</Refusal>}
    </>
  );
}
