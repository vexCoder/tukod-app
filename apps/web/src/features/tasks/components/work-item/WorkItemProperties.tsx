import {
  Button,
  ColumnMark,
  Flash,
  Icon,
  ItemAgent,
  Properties,
  Property,
  TagPicker,
  Tag,
} from '@tukod/ui';
import {Bot, FolderX, Milestone as MilestoneIcon, Target} from 'lucide-react';
import {useState} from 'react';
import {clockOf} from '@/components/chat-feed/ChatFeed';
import {
  type BoardWorkItem,
  messageOf,
  type SessionEvent,
  type Task,
  type Workflow,
} from '@/lib/api';
import {
  useGoals,
  useMilestones,
  useMoveWorkItem,
  usePatchWorkItem,
  useTags,
} from '../../api/board';
import {useUpdateWorkItem, useWorkItemEvents} from '../../api/work-items';
import {refusalWords, workersOf} from '../../utils/board/board';
import type {OneLine} from '../../utils/board/one-line';
import {agentRows} from '../../utils/work-item/agents';
import {agentOf, statusPhrase} from '../../utils/work-item/properties';
import {useLockedBy} from '../../hooks/read-only';
import {WorkItemContext} from './WorkItemContext';

export interface WorkItemPropertiesProps {
  task: Task;
  item: BoardWorkItem;
  board: Workflow;
  /** Its one line: what failed, what needs you, or what its agent is doing. */
  line: OneLine | null;
  /** Its sessions' streams, by id, for how full each one's context is. */
  feeds?: Readonly<Record<string, {events: readonly SessionEvent[]}>>;
}

/**
 * Beside its page: where it is and who works it, its named agents and their
 * conversations, its folder, its agents' context, where it can go, its
 * milestone, goals and tags.
 */
export function WorkItemProperties({
  task,
  item,
  board,
  line,
  feeds = {},
}: WorkItemPropertiesProps) {
  const {data: milestones} = useMilestones(task.id);
  const {data: goals} = useGoals(task.id);
  const {data: tags} = useTags(task.projectId);
  const {data: events} = useWorkItemEvents(task.id, item.number);
  const move = useMoveWorkItem(task);
  const update = useUpdateWorkItem(task);
  const patch = usePatchWorkItem();
  const [moveError, setMoveError] = useState<string | null>(null);
  const locked = useLockedBy();
  const readOnly = locked !== null;
  const [error, setError] = useState<string | null>(null);

  const column = board.columns.find(c => c.id === item.columnId);
  const worker =
    item.columnId === null
      ? null
      : (workersOf(board).get(item.columnId) ?? null);
  const busy = item.sessions.find(s => s.status === 'working');
  const working = busy ? agentOf(busy, board.agents) : null;
  const others = board.columns.filter(c => c.id !== item.columnId);
  const agents = agentRows(board.agents, item.sessions, events, clockOf);
  const milestone = milestones.find(m => m.id === item.milestoneId);
  const itsGoals = goals.filter(g => item.goalIds.includes(g.id));

  async function moveTo(to: (typeof board.columns)[number]) {
    setMoveError(null);
    try {
      const result = await move.mutateAsync({
        taskId: task.id,
        number: item.number,
        to: to.id,
      });
      if (!result.moved && result.refusal !== null) {
        setMoveError(refusalWords(item.number, to.name, result.refusal).line);
      }
    } catch (e) {
      setMoveError(messageOf(e));
    }
  }

  return (
    <Properties>
      <Property label="Status">
        <Flash value={item.columnId} className="flex items-center gap-8">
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
            · {statusPhrase(line, {working, worker})}
          </span>
        </Flash>
        {worker !== null && (
          <p className="flex items-center gap-6 text-small text-faint">
            <Icon icon={Bot} size={12} />
            {column?.name} sends it to {worker}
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
        {item.worktreePath !== null ? (
          <p className="font-mono text-small break-all text-muted">
            {item.worktreePath}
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
      <WorkItemContext item={item} agents={board.agents} feeds={feeds} />
      <Property label="Move to">
        {readOnly ? (
          <p className="text-small text-faint">
            {locked === 'approved'
              ? 'Nothing moves once the task is approved'
              : 'Nothing moves while the task is cancelled'}
          </p>
        ) : (
          <div className="flex flex-wrap gap-6">
            {others.map(to => (
              <Button key={to.id} onClick={() => moveTo(to)}>
                <ColumnMark color={to.color}>{to.name}</ColumnMark>
              </Button>
            ))}
          </div>
        )}
        {moveError && (
          <p role="alert" className="text-small text-failed">
            {moveError}
          </p>
        )}
      </Property>
      <Property label="Milestone">
        {milestone ? (
          <>
            <p className="flex items-center gap-8 text-body text-fg-soft">
              <Icon icon={MilestoneIcon} className="text-muted" />
              <span className="font-mono text-small text-faint">
                M{milestone.number}
              </span>
              {milestone.title}
            </p>
            {milestone.description && (
              <p className="pl-32 text-small text-faint">
                {milestone.description}
              </p>
            )}
          </>
        ) : (
          <p className="text-small text-faint">In no milestone</p>
        )}
      </Property>
      <Property label="Goals">
        {itsGoals.length === 0 ? (
          <p className="text-small text-faint">It serves no goal yet</p>
        ) : (
          <ul className="flex flex-col gap-8">
            {itsGoals.map(goal => (
              <li key={goal.id} className="flex flex-col gap-4">
                <p className="flex items-center gap-8 text-body text-fg-soft">
                  <Icon icon={Target} className="text-muted" />
                  <span className="font-mono text-small text-faint">
                    G{goal.number}
                  </span>
                  {goal.text}
                </p>
                {goal.description && (
                  <p className="pl-32 text-small text-faint">
                    {goal.description}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </Property>
      <Property label="Tags">
        {readOnly ? (
          <ItsTags
            names={item.tagIds.flatMap(
              id => tags.find(tag => tag.id === id)?.name ?? [],
            )}
          />
        ) : (
          <TagPicker
            tags={tags.map(tag => ({id: tag.id, label: tag.name}))}
            value={item.tagIds}
            onValueChange={tagIds => {
              // The tags show as picked at once, and as they were if refused.
              const before = item.tagIds;
              const setTags = (ids: string[]) =>
                patch(task.id, item.number, i => ({...i, tagIds: ids}));
              setTags(tagIds);
              update
                .mutateAsync({taskId: task.id, number: item.number, tagIds})
                .catch(e => {
                  setTags(before);
                  setError(messageOf(e));
                });
            }}
          />
        )}
      </Property>
      {error && (
        <p role="alert" className="text-small text-failed">
          {error}
        </p>
      )}
    </Properties>
  );
}

/** A work item's tags, only shown, as on a cancelled task. */
function ItsTags({names}: {names: readonly string[]}) {
  if (names.length === 0)
    return <p className="text-small text-faint">No tags</p>;
  return (
    <div className="flex flex-wrap gap-6">
      {names.map(name => (
        <Tag key={name} name={name} />
      ))}
    </div>
  );
}
