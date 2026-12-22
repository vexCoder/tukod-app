import {
  Button,
  ColumnMark,
  Flash,
  Icon,
  ItemAgent,
  Properties,
  Property,
} from '@tukod/ui';
import {FolderX, MessageSquare} from 'lucide-react';
import {useState} from 'react';
import {clockOf} from '@/components/chat-feed/ChatFeed';
import {
  type BoardTask,
  type Column,
  messageOf,
  type SessionEvent,
  type Workflow,
} from '@/lib/api';
import {useTaskEvents} from '../../api/activity';
import {useMoveTask} from '../../api/board';
import {useLockedBy} from '../../hooks/read-only';
import {useApproval} from '../../hooks/use-approval';
import {readerOf, refusalWords, workingNames} from '../../utils/board/board';
import {agentRows} from '../../utils/task/agents';
import {statusPhrase} from '../../utils/task/properties';
import {TaskContext} from './TaskContext';

export interface TaskPropertiesProps {
  task: BoardTask;
  /** Its project's board. `null` while the project has none. */
  board: Workflow | null;
  /** Its sessions' streams, by id, for how full each one's context is. */
  feeds?: Readonly<Record<string, {events: readonly SessionEvent[]}>>;
}

/**
 * Beside its page: the column it is in and what it is doing, where it can
 * go, its named agents and their conversations, its folder and its agents'
 * context.
 */
export function TaskProperties({task, board, feeds = {}}: TaskPropertiesProps) {
  const {data: events} = useTaskEvents(task.id);
  const move = useMoveTask(task.projectId);
  const approval = useApproval(task.projectId);
  const [error, setError] = useState<string | null>(null);
  const locked = useLockedBy();
  const columns = board?.columns ?? [];
  const named = board?.agents ?? [];
  const column = columns.find(c => c.id === task.columnId);
  const reader = readerOf(column, named);
  const agents = agentRows(named, task.sessions, events, clockOf);

  async function moveTo(to: Column): Promise<void> {
    setError(null);
    if (to.category === 'done') {
      approval.ask(task, to);
      return;
    }
    try {
      const result = await move.mutateAsync({taskId: task.id, to: to.id});
      if (!result.moved && result.refusal !== null) {
        setError(refusalWords(task.key, to.name, result.refusal).line);
      }
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <Properties>
      <Property label="Status">
        <Flash value={task.columnId} className="flex items-center gap-8">
          {column ? (
            <ColumnMark
              color={column.color}
              className="shrink-0 text-body font-semibold text-fg"
            >
              {column.name}
            </ColumnMark>
          ) : (
            <span className="text-body text-muted">In no column</span>
          )}
          <span className="min-w-0 text-small text-muted">
            · {statusPhrase(task, workingNames(task, named))}
          </span>
        </Flash>
        {reader !== null && locked === null && (
          <p className="flex items-center gap-6 text-small text-faint">
            <Icon icon={MessageSquare} size={12} />
            Comments here go to {reader}
          </p>
        )}
      </Property>

      <Property label="Move to">
        {locked !== null ? (
          <p className="text-small text-faint">
            {locked === 'approved'
              ? 'Nothing moves once the task is approved'
              : 'Nothing moves while the task is cancelled'}
          </p>
        ) : (
          <div className="flex flex-wrap gap-6">
            {columns
              .filter(c => c.id !== task.columnId)
              .map(to => (
                <Button key={to.id} onClick={() => moveTo(to)}>
                  <ColumnMark color={to.color}>{to.name}</ColumnMark>
                </Button>
              ))}
          </div>
        )}
        {error && (
          <p role="alert" className="text-small text-failed">
            {error}
          </p>
        )}
      </Property>

      {agents.length > 0 && (
        <Property label="Agents">
          <ul className="flex flex-col gap-10">
            {agents.map(agent => (
              <ItemAgent key={agent.name} {...agent} />
            ))}
          </ul>
        </Property>
      )}

      <Property label="Folder">
        {task.worktreePath !== null ? (
          <p className="font-mono text-small break-all text-muted">
            {task.worktreePath}
          </p>
        ) : (
          <p className="flex items-center gap-6 text-small text-faint">
            <Icon icon={FolderX} size={12} />
            {locked === 'approved'
              ? 'Gone: the task was approved'
              : 'Not made yet'}
          </p>
        )}
      </Property>

      <TaskContext task={task} agents={named} feeds={feeds} />
      {approval.dialog}
    </Properties>
  );
}
