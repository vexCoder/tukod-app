import {DocumentLayout, EmptyLayout, EmptyState, WindowCell} from '@tukod/ui';
import {FileX, Play} from 'lucide-react';
import {useState} from 'react';
import {useTask} from '../../api/tasks';
import {ScreenBar} from '@/components/layout/bar-slots';
import {messageOf, type Task} from '@/lib/api';
import {
  useBoard,
  useBoardItems,
  useStartWorkItems,
  useWatchBoard,
} from '../../api/board';
import {ReadOnly} from '../../hooks/read-only';
import {unstarted} from '../../utils/plan/work-items';
import {TaskBanner} from '../TaskBanner';
import {Goals} from './Goals';
import {Milestones} from './Milestones';
import {Questions} from './Questions';
import {TaskHead} from './TaskHead';

/**
 * A task's plan: the task itself, what is still to be decided, its goals,
 * and its milestones with their work items, each edited in place. A
 * cancelled task's plan can only be read, under its banner.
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
  const [refusal, setRefusal] = useState<string | null>(null);
  const cancelled = task.cancelledAt !== null;
  return (
    <ReadOnly value={cancelled}>
      <ScreenBar cells={<StartCell task={task} onRefused={setRefusal} />} />
      <DocumentLayout
        banner={<TaskBanner task={task} className="px-48" />}
        notice={refusal}
        head={<TaskHead task={task} />}
      >
        <Questions task={task} />
        <Goals taskId={task.id} />
        <Milestones task={task} />
      </DocumentLayout>
    </ReadOnly>
  );
}

/**
 * Starts the work items that haven't started, and their agents. What one
 * that didn't start says why is shown on the plan.
 */
function StartCell({
  task,
  onRefused,
}: {
  task: Task;
  onRefused: (refusal: string | null) => void;
}) {
  const {data: board} = useBoard(task.id);
  const {data: items} = useBoardItems(task.id);
  const start = useStartWorkItems(task);
  const numbers = unstarted(items, board);
  return (
    <WindowCell
      icon={Play}
      label="Start"
      tone="accent"
      disabled={task.cancelledAt !== null || numbers.length === 0}
      // A cancelled task's Start is off, and fainter than one with nothing to start.
      {...(task.cancelledAt !== null && {
        className: 'data-disabled:opacity-30',
      })}
      onClick={() =>
        start.mutateAsync({taskId: task.id, numbers}).then(
          results => {
            const reasons = results.flatMap(r => r.reason ?? []);
            onRefused(reasons.length > 0 ? reasons.join(' ') : null);
          },
          (error: unknown) => onRefused(messageOf(error)),
        )
      }
    />
  );
}
