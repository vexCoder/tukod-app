import {Link, useNavigate} from '@tanstack/react-router';
import {BackButton, Changes, EmptyState, Outcome, WindowCell} from '@tukod/ui';
import {FileQuestion, Play, SquareKanban} from 'lucide-react';
import {type ReactNode, useState} from 'react';
import {ScreenBar} from '@/components/layout/bar-slots';
import {
  useBoard,
  useBoardItems,
  useStartWorkItems,
} from '@/features/board/api/board';
import {useSessionFeeds} from '@/features/board/hooks/use-session-feeds';
import {AGENT, unstarted} from '@/features/board/utils/board';
import {changesOf} from '@/features/board/utils/changes';
import {oneLineOf} from '@/features/board/utils/one-line';
import {logsOf, storyOf} from '@/features/board/utils/story';
import {useTask} from '@/features/tasks/api/tasks';
import {messageOf, type Task, type Workflow} from '@/lib/api';
import {Comments} from './Comments';
import {TestCases} from './TestCases';
import {WorkItemHead} from './WorkItemHead';
import {WorkItemProperties} from './WorkItemProperties';

/** A work item's page, as an issue: what it is, its tests, changes and comments, and its properties. */
export function WorkItemScreen({
  projectId,
  taskId,
  number,
}: {
  projectId: string;
  taskId: string;
  number: number;
}) {
  const {data: task} = useTask(taskId);
  const {data: board} = useBoard(taskId);
  if (task === null || board === null) {
    return (
      <>
        <BackToBoard projectId={projectId} taskId={taskId} />
        <EmptyState icon={SquareKanban} title="This task is gone">
          It was removed, or its link is from somewhere else.
        </EmptyState>
      </>
    );
  }
  return <WorkItemPage task={task} board={board} number={number} />;
}

/** The window bar's way back to the task's board. */
function BackToBoard({
  projectId,
  taskId,
  cells,
}: {
  projectId: string;
  taskId: string;
  cells?: ReactNode;
}) {
  return (
    <ScreenBar cells={cells}>
      <BackButton
        to="Board"
        render={
          <Link
            to="/projects/$projectId/tasks/$taskId/board"
            params={{projectId, taskId}}
          />
        }
      />
    </ScreenBar>
  );
}

function WorkItemPage({
  task,
  board,
  number,
}: {
  task: Task;
  board: Workflow;
  number: number;
}) {
  const navigate = useNavigate();
  const {data: items} = useBoardItems(task);
  const item = items.find(i => i.number === number);
  const {feeds, listeners} = useSessionFeeds(
    item?.sessions.map(s => s.id) ?? [],
  );
  const start = useStartWorkItems(task);
  const [startError, setStartError] = useState<string | null>(null);

  if (!item) {
    return (
      <>
        <BackToBoard projectId={task.projectId} taskId={task.id} />
        <EmptyState icon={FileQuestion} title={`${task.key} has no W${number}`}>
          It was removed, or its link is from somewhere else.
        </EmptyState>
      </>
    );
  }

  const story = storyOf(logsOf(item, feeds));
  const line = oneLineOf({
    events: story.events,
    statuses: item.sessions.map(s => s.status),
  });
  const changes = changesOf(story.events, task.worktreePath);
  const working = item.sessions.some(s => s.status === 'working');
  const startable = unstarted(board.columns, [item]).length > 0;

  async function startIt(): Promise<void> {
    setStartError(null);
    try {
      const [result] = await start.mutateAsync({
        taskId: task.id,
        numbers: [number],
      });
      if (result && !result.started) setStartError(result.reason);
    } catch (e) {
      setStartError(messageOf(e));
    }
  }

  return (
    <>
      <BackToBoard
        projectId={task.projectId}
        taskId={task.id}
        cells={
          <WindowCell
            icon={Play}
            label="Start"
            tone="accent"
            disabled={!startable}
            onClick={startIt}
          />
        }
      />
      {listeners}
      <div className="flex min-h-full">
        <article
          aria-label={`W${item.number} ${item.title}`}
          className="flex min-w-0 flex-1 flex-col gap-28 px-56 pt-28 pb-40"
        >
          <div className="flex max-w-720 flex-col gap-28">
            <WorkItemHead
              task={task}
              item={item}
              onRemoved={() =>
                navigate({
                  to: '/projects/$projectId/tasks/$taskId/board',
                  params: {projectId: task.projectId, taskId: task.id},
                })
              }
            />
            {startError && (
              <p role="alert" className="text-small text-failed">
                {startError}
              </p>
            )}
            {item.outcome && <Outcome by={AGENT}>{item.outcome}</Outcome>}
            <TestCases taskId={task.id} number={item.number} />
            {changes.length > 0 && (
              <Changes
                files={changes}
                live={working ? AGENT : undefined}
                open={changes.slice(0, 1).map(f => f.path)}
              />
            )}
            <Comments
              task={task}
              item={item}
              columns={board.columns}
              feeds={feeds}
            />
          </div>
        </article>
        <WorkItemProperties task={task} item={item} board={board} line={line} />
      </div>
    </>
  );
}
