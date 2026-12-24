import {
  AgentSwitch,
  Button,
  ColumnMark,
  Flash,
  Icon,
  ItemAgent,
  Properties,
  Property,
} from '@tukod/ui';
import {FolderX} from 'lucide-react';
import {useState} from 'react';
import {clockOf} from '@/components/chat-feed/ChatFeed';
import {useNow} from '@/hooks/use-now';
import {
  type BoardTask,
  type Column,
  messageOf,
  type SessionEvent,
  type Workflow,
  type WorkflowAgent,
} from '@/lib/api';
import {useTaskEvents} from '../../api/activity';
import {useBoardTasks, useMoveTask} from '../../api/board';
import {useAgentSwitch} from '../../hooks/use-agent-switch';
import {useLockedBy} from '../../hooks/read-only';
import {refusalWords, statusWord} from '../../utils/board/board';
import {startedEarly} from '../../utils/task/links';
import {agentRows} from '../../utils/task/agents';
import {SideWorkItems} from './SideWorkItems';
import {TaskContext} from './TaskContext';
import {TaskFiles} from './TaskFiles';

export interface TaskPropertiesProps {
  task: BoardTask;
  /** Its project's board. `null` while the project has none. */
  board: Workflow | null;
  /** Its sessions' streams, by id, for how full each one's context is. */
  feeds?: Readonly<Record<string, {events: readonly SessionEvent[]}>>;
}

/**
 * Beside its page: the column it is in and what it is doing, where it can
 * go, its named agents with what stops or continues each, its work items, its
 * env and files, its folder and its agents' context.
 */
export function TaskProperties({task, board, feeds = {}}: TaskPropertiesProps) {
  const move = useMoveTask(task.projectId);
  const {data: tasks} = useBoardTasks(task.projectId);
  const [error, setError] = useState<string | null>(null);
  /** What it still needs, as it was just started anyway. */
  const [early, setEarly] = useState<string | null>(null);
  const locked = useLockedBy();
  const columns = board?.columns ?? [];
  const named = board?.agents ?? [];
  const column = columns.find(c => c.id === task.columnId);

  async function moveTo(to: Column): Promise<void> {
    setError(null);
    setEarly(null);
    try {
      const result = await move.mutateAsync({taskId: task.id, to: to.id});
      if (!result.moved && result.refusal !== null) {
        setError(refusalWords(task.key, to.name, result.refusal).line);
      }
      if (result.moved) setEarly(startedEarly(task, to, tasks));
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
            · {statusWord(task)}
          </span>
        </Flash>
      </Property>

      <Property label="Move to">
        {locked !== null ? (
          <p className="text-small text-faint">
            {locked === 'cancelled'
              ? 'Nothing moves while the task is cancelled'
              : 'Nothing moves once the task is archived'}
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
        {early && (
          <p role="status" className="text-small text-hue-amber">
            {early}
          </p>
        )}
      </Property>

      <Agents task={task} named={named} />
      <SideWorkItems task={task} />

      <TaskFiles task={task} />

      <Property label="Folder">
        {task.worktreePath !== null ? (
          <p className="font-mono text-small break-all text-muted select-text">
            {task.worktreePath}
          </p>
        ) : (
          <p className="flex items-center gap-6 text-small text-faint">
            <Icon icon={FolderX} size={12} />
            {locked === 'archived'
              ? 'Gone: the task is archived'
              : 'Not made yet'}
          </p>
        )}
      </Property>

      <TaskContext task={task} agents={named} feeds={feeds} />
    </Properties>
  );
}

/** Its named agents: whether each runs, or why it stopped, and what stops or continues it. */
function Agents({
  task,
  named,
}: {
  task: BoardTask;
  named: readonly WorkflowAgent[];
}) {
  const {data: events} = useTaskEvents(task.id);
  const {press, error} = useAgentSwitch(task);
  // It counts each second only while one runs.
  const now = useNow(task.agents.some(a => a.running) ? 1000 : 60_000);
  const rows = agentRows(named, task.agents, events, now, clockOf);
  if (rows.length === 0 && error === null) return null;
  return (
    <Property label="Agents">
      <ul className="flex flex-col gap-10">
        {rows.map(row => (
          <ItemAgent
            key={row.id}
            name={row.name}
            agent={row.agent}
            running={row.running}
            line={row.line}
            tone={row.tone}
            action={
              (row.running || row.canContinue) && (
                <AgentSwitch
                  name={row.name}
                  running={row.running}
                  onClick={() => press(row)}
                />
              )
            }
          />
        ))}
      </ul>
      {error && (
        <p role="alert" className="text-small text-failed">
          {error}
        </p>
      )}
    </Property>
  );
}
