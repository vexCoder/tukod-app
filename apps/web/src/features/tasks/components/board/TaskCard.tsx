import {Link} from '@tanstack/react-router';
import {EventLine, KanbanCard, TextAction} from '@tukod/ui';
import {
  Ban,
  CircleHelp,
  CircleStop,
  Hammer,
  type LucideIcon,
  Play,
  TriangleAlert,
} from 'lucide-react';
import type {BoardTask, Workflow} from '@/lib/api';
import {useStoppedTask} from '../../hooks/use-stopped';
import {
  cardLineOf,
  isWorking,
  itemsDone,
  type LineAbout,
  type Refused,
} from '../../utils/board/board';

const ICONS: Record<LineAbout, LucideIcon> = {
  question: CircleHelp,
  permission: TriangleAlert,
  refused: Ban,
  stopped: CircleStop,
  would_lose: TriangleAlert,
  working: Hammer,
};

export interface TaskCardProps {
  task: BoardTask;
  /** The board's named agents, to say who works on it. */
  agents: Workflow['agents'];
  /** A move of it the workflow just refused: a red edge, and its words lead the line. */
  refused?: Refused | null;
  /** What couldn't be done with it, under its line. */
  error?: string | null;
}

/**
 * A task on its project's board, opening its page from its title: how many
 * of its work items are done, what waits on the person or is being done,
 * and what to do with it when it stopped. A cancelled or approved one is
 * faint.
 */
export function TaskCard({
  task,
  agents,
  refused = null,
  error = null,
}: TaskCardProps) {
  const {stopped, error: failed, dialog} = useStoppedTask(task);
  const line = cardLineOf(task, agents, refused);
  const wrong = error ?? failed;
  return (
    <>
      <KanbanCard
        // A new refusal shakes it again.
        key={refused?.id ?? 'card'}
        id={task.key}
        title={task.title}
        description={task.goal.split('\n')[0] || undefined}
        items={itemsDone(task)}
        tests={task.tests.total > 0 ? task.tests : undefined}
        type={task.type}
        faint={task.cancelledAt !== null || task.approvedAt !== null}
        event={
          (line || wrong) && (
            <>
              {line && (
                <EventLine
                  tone={line.tone}
                  icon={ICONS[line.about]}
                  of={line.of}
                  id={line.id}
                >
                  {line.text}
                </EventLine>
              )}
              {wrong && (
                <p role="alert" className="text-small text-failed">
                  {wrong}
                </p>
              )}
            </>
          )
        }
        actions={
          stopped && (
            <>
              <TextAction kind="go" icon={Play} onClick={stopped.go}>
                {stopped.goLabel}
              </TextAction>
              {stopped.stop && (
                <TextAction
                  kind="link"
                  icon={CircleStop}
                  onClick={stopped.stop}
                >
                  Stop here
                </TextAction>
              )}
            </>
          )
        }
        state={isWorking(task) ? 'working' : 'idle'}
        refused={refused !== null}
        render={
          <Link
            to="/projects/$projectId/tasks/$taskId"
            params={{projectId: task.projectId, taskId: task.id}}
            // The card is dragged, not the link: a link's own drag would end it.
            draggable={false}
          />
        }
      />
      {dialog}
    </>
  );
}
