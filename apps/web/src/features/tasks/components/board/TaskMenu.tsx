import {useQuery} from '@tanstack/react-query';
import {useNavigate} from '@tanstack/react-router';
import {
  AgentLogo,
  ColumnMark,
  ContextMenu,
  type MenuAction,
  MenuEntry,
  MenuLine,
  MenuMore,
  MenuRow,
  MenuSection,
} from '@tukod/ui';
import {ArrowRightLeft, Play, Square} from 'lucide-react';
import type {ReactNode} from 'react';
import {clockOf} from '@/components/chat-feed/ChatFeed';
import {useNow} from '@/hooks/use-now';
import type {BoardTask, TaskAgent, Workflow} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';
import {useTaskEditor} from '@/stores/task-editor';
import {lockedBy} from '../../hooks/read-only';
import {useTaskActions} from '../../hooks/use-task-actions';
import {agentRows} from '../../utils/task/agents';

export interface TaskMenuProps {
  task: BoardTask;
  board: Workflow;
  /** Moves it to this column, as dropping its card there does. */
  onMove: (to: string) => void;
  /** Stops the agent if it runs, else has it go on. */
  onPress: (agent: Pick<TaskAgent, 'id' | 'running'>) => void;
  /** Its card, or its row in the list. */
  children: ReactNode;
}

/**
 * What a right-click on a task offers, on the board and in the list: its
 * agents, each stopped or continued from its row, where it can move, and
 * editing, cancelling, archiving and deleting it. A cancelled or archived
 * one only comes back or goes.
 */
export function TaskMenu({
  task,
  board,
  onMove,
  onPress,
  children,
}: TaskMenuProps) {
  const navigate = useNavigate();
  const editTask = useTaskEditor(s => s.edit);
  const actions = useTaskActions(task, {
    onEdit: () => {
      editTask(task.id);
      void navigate({
        to: '/projects/$projectId/tasks/$taskId',
        params: {projectId: task.projectId, taskId: task.id},
      });
    },
  });
  const open = lockedBy(task) === null;
  const entries = (danger: boolean) =>
    actions.items
      .filter(action => (action.danger ?? false) === danger)
      .map((action: MenuAction) => (
        <MenuEntry key={action.label} action={action} />
      ));
  const kept = entries(false);
  return (
    <>
      <ContextMenu
        menu={
          <>
            {open && <Agents task={task} board={board} onPress={onPress} />}
            {kept.length > 0 && (
              <>
                <MenuSection title="Ticket">
                  {open && (
                    <MenuMore icon={ArrowRightLeft} label="Move to">
                      {board.columns
                        .filter(column => column.id !== task.columnId)
                        .map(column => (
                          <MenuRow
                            key={column.id}
                            icon={
                              <ColumnMark color={column.color} decorative />
                            }
                            onSelect={() => onMove(column.id)}
                          >
                            {column.name}
                          </MenuRow>
                        ))}
                    </MenuMore>
                  )}
                  {kept}
                </MenuSection>
                <MenuLine />
              </>
            )}
            {entries(true)}
          </>
        }
      >
        {children}
      </ContextMenu>
      {actions.dialogs}
    </>
  );
}

/** The task's agents that have worked on it, as its page has them. */
function Agents({
  task,
  board,
  onPress,
}: Omit<TaskMenuProps, 'onMove' | 'children'>) {
  const trpc = useTRPC();
  // Only an agent whose conversation ended needs them: the rest show at once.
  const {data: events = []} = useQuery(
    trpc.tasks.listEvents.queryOptions({id: task.id}),
  );
  const now = useNow(1000);
  const rows = agentRows(board.agents, task.agents, events, now, clockOf);
  if (rows.length === 0) return null;
  return (
    <>
      <MenuSection title="Agents">
        {rows.map(row => {
          const switches = row.running || row.canContinue;
          return (
            <MenuRow
              key={row.id}
              icon={<AgentLogo agent={row.agent} />}
              status={row.line}
              tone={row.running ? 'working' : row.tone}
              {...(switches && {
                end: row.running ? Square : Play,
                does: `${row.running ? 'Stop' : 'Continue'} ${row.name}`,
                onSelect: () => onPress(row),
              })}
            >
              {row.name}
            </MenuRow>
          );
        })}
      </MenuSection>
      <MenuLine />
    </>
  );
}
