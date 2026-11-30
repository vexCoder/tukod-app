import {Link, useNavigate} from '@tanstack/react-router';
import {
  BackButton,
  Changes,
  EmptyLayout,
  EmptyState,
  Outcome,
  SplitLayout,
  WindowCell,
} from '@tukod/ui';
import {FileQuestion, Play, SquareKanban} from 'lucide-react';
import {type ReactNode, useState} from 'react';
import {useTask} from '../../api/tasks';
import {ScreenBar} from '@/components/layout/bar-slots';
import {messageOf, type Task, type Workflow} from '@/lib/api';
import {
  useBoard,
  useBoardItems,
  useWatchBoard,
  useStartWorkItems,
} from '../../api/board';
import {ReadOnly} from '../../hooks/read-only';
import {useSessionFeeds} from '../../hooks/use-session-feeds';
import {AGENT, unstarted} from '../../utils/board/board';
import {changesOf} from '../../utils/board/changes';
import {oneLineOf} from '../../utils/board/one-line';
import {logsOf, storyOf} from '../../utils/board/story';
import {TaskBanner} from '../TaskBanner';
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
        <EmptyLayout>
          <EmptyState icon={SquareKanban} title="This task is gone">
            It was removed, or its link is from somewhere else.
          </EmptyState>
        </EmptyLayout>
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
  useWatchBoard(task);
  const {data: items} = useBoardItems(task.id);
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
        <EmptyLayout>
          <EmptyState
            icon={FileQuestion}
            title={`${task.key} has no W${number}`}
          >
            It was removed, or its link is from somewhere else.
          </EmptyState>
        </EmptyLayout>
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
  // A cancelled task's work items can only be read, under its banner.
  const cancelled = task.cancelledAt !== null;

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
    <ReadOnly value={cancelled}>
      <BackToBoard
        projectId={task.projectId}
        taskId={task.id}
        cells={
          <WindowCell
            icon={Play}
            label="Start"
            tone="accent"
            disabled={cancelled || !startable}
            // A cancelled task's Start is off, and fainter than one with nothing to start.
            {...(cancelled && {className: 'data-disabled:opacity-30'})}
            onClick={startIt}
          />
        }
      />
      {listeners}
      <SplitLayout
        banner={<TaskBanner task={task} className="px-56" />}
        label={`W${item.number} ${item.title}`}
        notice={startError}
        side={
          <WorkItemProperties
            task={task}
            item={item}
            board={board}
            line={line}
            feeds={feeds}
          />
        }
      >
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
      </SplitLayout>
    </ReadOnly>
  );
}
