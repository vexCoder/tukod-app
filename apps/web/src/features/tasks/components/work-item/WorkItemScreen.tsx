import {Link, useNavigate} from '@tanstack/react-router';
import {
  BackButton,
  EmptyLayout,
  EmptyState,
  Outcome,
  SplitLayout,
  TaggedText,
} from '@tukod/ui';
import {FileQuestion, SquareKanban} from 'lucide-react';
import {ScreenBar} from '@/components/layout/bar-slots';
import type {Task, WorkItem} from '@/lib/api';
import {useWatchBoard} from '../../api/board';
import {useWorkItems} from '../../api/plan';
import {useTask} from '../../api/tasks';
import {lockedBy, ReadOnly} from '../../hooks/read-only';
import {TaskBanner} from '../TaskBanner';
import {TaskTags} from '../TaskTags';
import {TestCases} from './TestCases';
import {WorkItemHead} from './WorkItemHead';
import {WorkItemProperties} from './WorkItemProperties';

/**
 * A work item's page, one step of its task: what it is, the changes asked
 * for, what its agent said it did, its test cases, and its properties. What
 * is said about it is in its task's activity.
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
              search={{tab: 'items'}}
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
          <WorkItemPage task={task} number={number} />
        </TaskTags>
      )}
    </>
  );
}

function WorkItemPage({task, number}: {task: Task; number: number}) {
  const {data: items} = useWorkItems(task.id);
  const item = items.find(i => i.number === number);
  if (!item) {
    return (
      <EmptyLayout>
        <EmptyState icon={FileQuestion} title={`${task.key} has no W${number}`}>
          It was removed, or its link is from somewhere else.
        </EmptyState>
      </EmptyLayout>
    );
  }
  return <ItemPage task={task} item={item} />;
}

function ItemPage({task, item}: {task: Task; item: WorkItem}) {
  const navigate = useNavigate();
  return (
    <ReadOnly value={lockedBy(task)}>
      <SplitLayout
        banner={<TaskBanner task={task} className="px-56" />}
        label={`W${item.number} ${item.title}`}
        side={<WorkItemProperties task={task} item={item} />}
      >
        <WorkItemHead
          task={task}
          item={item}
          onRemoved={() =>
            navigate({
              to: '/projects/$projectId/tasks/$taskId',
              search: {tab: 'items'},
              params: {projectId: task.projectId, taskId: task.id},
            })
          }
        />
        {item.request && (
          <section
            aria-label="Changes asked for"
            className="flex flex-col gap-6"
          >
            <h2 className="text-body font-semibold text-fg-soft">
              Changes asked for
            </h2>
            <p className="text-body whitespace-pre-wrap text-fg-soft">
              <TaggedText text={item.request} />
            </p>
          </section>
        )}
        {item.outcome && <Outcome by="its agent">{item.outcome}</Outcome>}
        <TestCases task={task} number={item.number} />
      </SplitLayout>
    </ReadOnly>
  );
}
