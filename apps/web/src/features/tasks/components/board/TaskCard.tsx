import {Link} from '@tanstack/react-router';
import {AgentSwitch, EventLine, KanbanCard, TextAction} from '@tukod/ui';
import {
  Ban,
  CircleHelp,
  CircleStop,
  Hammer,
  type LucideIcon,
  Play,
  TriangleAlert,
} from 'lucide-react';
import type {BoardTask} from '@/lib/api';
import {useAgentSwitch} from '../../hooks/use-agent-switch';
import {useWouldLose} from '../../hooks/use-would-lose';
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
  /** A move of it the workflow just refused: a red edge, and its words lead the line. */
  refused?: Refused | null;
  /** What couldn't be done with it, under its line. */
  error?: string | null;
}

/**
 * A task on its project's board, opening its page from its title: how many
 * of its work items are done, what waits on the person or is being done,
 * and what stops or continues its agent. A cancelled or approved one is
 * faint.
 */
export function TaskCard({task, refused = null, error = null}: TaskCardProps) {
  const {press, error: unswitched} = useAgentSwitch(task);
  const {loses, approve, error: unapproved, dialog} = useWouldLose(task);
  const line = cardLineOf(task, refused);
  const agent = line?.agent;
  const wrong = error ?? unswitched ?? unapproved;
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
          loses !== null && (
            <TextAction kind="go" icon={Play} onClick={approve}>
              Approve anyway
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
      {dialog}
    </>
  );
}
