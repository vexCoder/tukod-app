import {Link} from '@tanstack/react-router';
import {
  BackButton,
  EmptyLayout,
  EmptyState,
  SplitLayout,
  StopBox,
} from '@tukod/ui';
import {FileX} from 'lucide-react';
import {ScreenBar} from '@/components/layout/bar-slots';
import type {BoardTask, Task, Workflow} from '@/lib/api';
import {useBoard, useBoardTasks, useWatchBoard} from '../../api/board';
import {useTask} from '../../api/tasks';
import {lockedBy, ReadOnly} from '../../hooks/read-only';
import {useSessionFeeds} from '../../hooks/use-session-feeds';
import {useStoppedTask} from '../../hooks/use-stopped';
import {TaskBanner} from '../TaskBanner';
import {Goals} from './Goals';
import {Milestones} from './Milestones';
import {Refusal} from './parts';
import {Questions} from './Questions';
import {TaskActivity} from './TaskActivity';
import {TaskHead} from './TaskHead';
import {TaskProperties} from './TaskProperties';

/**
 * A task's page: what it is, what waits on the person, its goals, its
 * milestones with their work items, and everything said and done in it, with
 * a box to comment; beside it, where it is and who works on it. A cancelled
 * or approved task can only be read, under its banner.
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
  return (
    <>
      <ScreenBar>
        <BackButton
          to="Board"
          render={<Link to="/projects/$projectId/tasks" params={{projectId}} />}
        />
      </ScreenBar>
      {!task || !onBoard ? (
        <EmptyLayout>
          <EmptyState icon={FileX} title="This task is gone">
            It was removed, or its link is from somewhere else.
          </EmptyState>
        </EmptyLayout>
      ) : (
        <TaskPage task={task} onBoard={onBoard} board={board} />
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
  return (
    <ReadOnly value={locked}>
      {listeners}
      <SplitLayout
        banner={<TaskBanner task={task} className="px-56" />}
        label={`${task.key} ${task.title}`}
        side={<TaskProperties task={onBoard} board={board} feeds={feeds} />}
      >
        <TaskHead task={task} />
        {locked === null && <Stopped task={onBoard} />}
        <Questions task={task} sessions={onBoard.sessions} />
        <Goals taskId={task.id} />
        <Milestones task={task} waits={onBoard.attention !== null} />
        <TaskActivity
          task={onBoard}
          agents={board?.agents ?? []}
          feeds={feeds}
        />
      </SplitLayout>
    </ReadOnly>
  );
}

/** What stopped, with the ways on; or why it didn't move or start. */
function Stopped({task}: {task: BoardTask}) {
  const {stopped, error, dialog} = useStoppedTask(task);
  const {attention} = task;
  return (
    <>
      {stopped ? (
        <StopBox
          title={stopped.title}
          goLabel={stopped.goLabel}
          onGo={stopped.go}
          {...(stopped.stop && {onStop: stopped.stop})}
        >
          {stopped.message}
        </StopBox>
      ) : (
        (attention?.kind === 'refused' || attention?.kind === 'stopped') && (
          <Refusal>{attention.message}</Refusal>
        )
      )}
      {error && <Refusal>{error}</Refusal>}
      {dialog}
    </>
  );
}
