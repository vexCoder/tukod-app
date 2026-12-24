import {Link} from '@tanstack/react-router';
import {AgentSwitch, KanbanCard, TextAction} from '@tukod/ui';
import {RotateCcw} from 'lucide-react';
import type {BoardTask, Workflow} from '@/lib/api';
import {useCleanTask} from '../../api/tasks';
import {lockedBy} from '../../hooks/read-only';
import {useAgentSwitch} from '../../hooks/use-agent-switch';
import {
  cardLineOf,
  isWorking,
  itemsDone,
  type Refused,
} from '../../utils/board/board';
import {TaskLine} from './TaskLine';
import {TaskMenu} from './TaskMenu';

export interface TaskCardProps {
  task: BoardTask;
  board: Workflow;
  /** Moves it to this column, from its menu. */
  onMove: (to: string) => void;
  /** A move of it the workflow just refused: a red edge, and its words lead the line. */
  refused?: Refused | null;
  /** What couldn't be done with it, under its line. */
  error?: string | null;
}

/**
 * A task on its project's board, opening its page from its title: how many
 * of its work items are done, what waits on the person or is being done,
 * and what stops or continues its agent; right-click for its menu. A
 * cancelled one is faint, and so is one being archived or deleted.
 */
export function TaskCard({
  task,
  board,
  onMove,
  refused = null,
  error = null,
}: TaskCardProps) {
  const {press, error: unswitched} = useAgentSwitch(task);
  const clean = useCleanTask(task);
  const {cleaning} = task;
  const line = cardLineOf(task, refused);
  const agent = line?.agent;
  const wrong = error ?? unswitched;
  return (
    <>
      <TaskMenu
        task={task}
        board={board}
        onMove={onMove}
        onPress={agent => void press(agent)}
      >
        <KanbanCard
          // A new refusal shakes it again.
          key={refused?.id ?? 'card'}
          id={task.key}
          title={task.title}
          description={task.overview.split('\n')[0] || undefined}
          items={itemsDone(task)}
          tests={task.tests.total > 0 ? task.tests : undefined}
          type={task.type}
          faint={lockedBy(task) !== null}
          event={
            (line || wrong) && (
              <>
                {line && <TaskLine line={line} />}
                {wrong && (
                  <p
                    role="alert"
                    // The card is dragged by it too.
                    className="text-small text-failed select-none"
                  >
                    {wrong}
                  </p>
                )}
              </>
            )
          }
          action={
            agent && (
              <AgentSwitch
                name={agent.name}
                running={agent.running}
                onClick={() => press(agent)}
              />
            )
          }
          actions={
            cleaning !== null &&
            cleaning.error !== null && (
              <TextAction
                kind="go"
                icon={RotateCcw}
                onClick={() => clean.mutateAsync(cleaning.kind).catch(() => {})}
              >
                Try again
              </TextAction>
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
      </TaskMenu>
    </>
  );
}
