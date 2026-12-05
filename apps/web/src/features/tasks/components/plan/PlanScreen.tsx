import {DocumentLayout, EmptyLayout, EmptyState} from '@tukod/ui';
import {FileX} from 'lucide-react';
import {useTask} from '../../api/tasks';
import type {Task} from '@/lib/api';
import {useWatchBoard} from '../../api/board';
import {lockedBy, ReadOnly} from '../../hooks/read-only';
import {TaskBanner} from '../TaskBanner';
import {Goals} from './Goals';
import {Milestones} from './Milestones';
import {Questions} from './Questions';
import {TaskHead} from './TaskHead';

/**
 * A task's plan: the task itself, what is still to be decided, its goals,
 * and its milestones with their work items, each edited in place. A
 * cancelled or approved task's plan can only be read, under its banner.
 */
export function PlanScreen({taskId}: {projectId: string; taskId: string}) {
  const {data: task} = useTask(taskId);
  if (!task) {
    return (
      <EmptyLayout>
        <EmptyState icon={FileX} title="This task is gone">
          It was removed, or its link is from somewhere else.
        </EmptyState>
      </EmptyLayout>
    );
  }
  return <Plan task={task} />;
}

function Plan({task}: {task: Task}) {
  useWatchBoard(task);
  // A work item starts from its card or its own page, not from the plan.
  return (
    <ReadOnly value={lockedBy(task)}>
      <DocumentLayout
        banner={<TaskBanner task={task} className="px-48" />}
        head={<TaskHead task={task} />}
      >
        <Questions task={task} />
        <Goals taskId={task.id} />
        <Milestones task={task} />
      </DocumentLayout>
    </ReadOnly>
  );
}
