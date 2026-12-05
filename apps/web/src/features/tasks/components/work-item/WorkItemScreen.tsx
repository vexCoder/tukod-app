import {Link, useNavigate} from '@tanstack/react-router';
import {
  BackButton,
  EmptyLayout,
  EmptyState,
  LoopStop,
  Outcome,
  SplitLayout,
} from '@tukod/ui';
import {FileQuestion, SquareKanban} from 'lucide-react';
import {useState} from 'react';
import {useTask} from '../../api/tasks';
import {ScreenBar} from '@/components/layout/bar-slots';
import {
  type BoardWorkItem,
  messageOf,
  type Task,
  type Workflow,
} from '@/lib/api';
import {
  useBoard,
  useBoardItems,
  useHeldLoop,
  useWatchBoard,
  useStartWorkItems,
  useWorkflowProblems,
} from '../../api/board';
import {useWorkItemEvents} from '../../api/work-items';
import {lockedBy, ReadOnly} from '../../hooks/read-only';
import {useSessionFeeds} from '../../hooks/use-session-feeds';
import type {SessionFeed} from '@/api/sessions';
import {itemLineOf, oneLineOf, roundsOf} from '../../utils/board/one-line';
import {mergedEvents} from '../../utils/work-item/activity';
import {agentOf} from '../../utils/work-item/properties';
import {canStart} from '../../utils/work-item/start';
import {TaskBanner} from '../TaskBanner';
import {ItemChanges} from './ItemChanges';
import {TestCases} from './TestCases';
import {WorkItemActivity} from './WorkItemActivity';
import {WorkItemHead} from './WorkItemHead';
import {WorkItemProperties} from './WorkItemProperties';
import {StartButton} from './StartButton';

/**
 * A work item's page, as an issue: what it is, a loop the workflow stopped,
 * its tests, changes and activity, and its properties.
 */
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
function BackToBoard({projectId, taskId}: {projectId: string; taskId: string}) {
  return (
    <ScreenBar>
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
  useWatchBoard(task);
  const {data: items} = useBoardItems(task.id);
  const item = items.find(i => i.number === number);
  const {feeds, listeners} = useSessionFeeds(
    item?.sessions.map(s => s.id) ?? [],
  );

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
  return (
    <>
      {listeners}
      <ItemPage task={task} board={board} item={item} feeds={feeds} />
    </>
  );
}

function ItemPage({
  task,
  board,
  item,
  feeds,
}: {
  task: Task;
  board: Workflow;
  item: BoardWorkItem;
  feeds: Readonly<Record<string, SessionFeed>>;
}) {
  const navigate = useNavigate();
  const {data: listed} = useWorkItemEvents(task.id, item.number);
  const start = useStartWorkItems(task);
  const {keepGoing, stopHere} = useHeldLoop(task);
  const {data: problems} = useWorkflowProblems(board.workflow.id);
  const [notice, setNotice] = useState<string | null>(null);

  const events = mergedEvents(
    listed,
    item.sessions.map(s => ({
      sessionId: s.id,
      author: agentOf(s, board.agents),
      events: feeds[s.id]?.events ?? [],
      draft: feeds[s.id]?.draft ?? null,
    })),
  );
  const line = itemLineOf(
    item,
    oneLineOf({events, statuses: item.sessions.map(s => s.status)}),
  );
  const finished = events.findLast(e => e.type === 'finished');
  // A cancelled or approved task's work items can only be read, under its banner.
  const locked = lockedBy(task);
  const startable = canStart({
    item,
    board,
    problems,
    locked: locked !== null,
  });
  const column = board.columns.find(c => c.id === item.columnId);
  const done = board.columns.find(c => c.category === 'done');
  const heldBy = item.held
    ? (board.agents.find(a => a.id === item.held?.agentId)?.name ?? 'its agent')
    : null;
  const which = {taskId: task.id, number: item.number};

  /** Starts this item now, as its card's Play does; `true` once it started. */
  async function startIt(): Promise<boolean> {
    setNotice(null);
    try {
      const [result] = await start.mutateAsync({
        taskId: task.id,
        numbers: [item.number],
      });
      if (result?.started) return true;
      setNotice(result?.reason ?? 'It didn’t start.');
      return false;
    } catch (e) {
      setNotice(messageOf(e));
      return false;
    }
  }

  return (
    <ReadOnly value={locked}>
      <BackToBoard projectId={task.projectId} taskId={task.id} />
      <SplitLayout
        banner={<TaskBanner task={task} className="px-56" />}
        label={`W${item.number} ${item.title}`}
        notice={notice}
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
          action={<StartButton shown={startable} onStart={startIt} />}
          onRemoved={() =>
            navigate({
              to: '/projects/$projectId/tasks/$taskId/board',
              params: {projectId: task.projectId, taskId: task.id},
            })
          }
        />
        {item.held && (
          <LoopStop
            rounds={roundsOf(item)}
            disabled={locked !== null}
            note={`Keep going allows 5 more rounds. Stop here leaves W${item.number} in ${column?.name ?? 'its column'} for you${done ? `; drag it to ${done.name} when it’s good` : ''}.`}
            onKeepGoing={() =>
              keepGoing.mutateAsync(which).then(
                () => setNotice(null),
                (e: unknown) => setNotice(messageOf(e)),
              )
            }
            onStopHere={() =>
              stopHere.mutateAsync(which).then(
                () => setNotice(null),
                (e: unknown) => setNotice(messageOf(e)),
              )
            }
          >
            {`W${item.number} was sent to ${heldBy} ${roundsOf(item)} times without you stepping in. It’s held in ${column?.name ?? 'its column'}. Keep going?`}
          </LoopStop>
        )}
        {item.outcome && (
          <Outcome by={finished?.author ?? 'its agent'}>{item.outcome}</Outcome>
        )}
        <TestCases taskId={task.id} number={item.number} />
        {/* Its changes, as the Changes page shows them. */}
        <ItemChanges task={task} item={item} board={board} />
        <WorkItemActivity
          task={task}
          item={item}
          agents={board.agents}
          feeds={feeds}
        />
      </SplitLayout>
    </ReadOnly>
  );
}
