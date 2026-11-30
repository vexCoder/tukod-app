import {
  Button,
  ColumnMark,
  EditPanel,
  Flash,
  Icon,
  Properties,
  Property,
  TagPicker,
  Tag,
  TextAction,
  TextField,
} from '@tukod/ui';
import {
  Bot,
  Check,
  Eye,
  Milestone as MilestoneIcon,
  Pencil,
  Target,
  Undo2,
  User,
} from 'lucide-react';
import {useState} from 'react';
import {
  type BoardWorkItem,
  messageOf,
  type SessionEvent,
  type Task,
  type Transition,
  type Workflow,
} from '@/lib/api';
import {
  useGoals,
  useMilestones,
  useMoveWorkItem,
  usePatchWorkItem,
  useTags,
} from '../../api/board';
import {useApproval, useUpdateWorkItem} from '../../api/work-items';
import {movesFrom} from '../../utils/board/board';
import type {OneLine} from '../../utils/board/one-line';
import {
  accessPhrase,
  ownMovePhrase,
  statusPhrase,
} from '../../utils/work-item/properties';
import {useReadOnly} from '../../hooks/read-only';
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

const ACCESS_ICONS = {edit: Pencil, read: Eye, you: User} as const;

/** Beside its page: where it is, where it can go, its approval, milestone, goals and tags. */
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
  const move = useMoveWorkItem(task);
  const {approve, unapprove} = useApproval(task);
  const update = useUpdateWorkItem(task);
  const patch = usePatchWorkItem();
  const [asking, setAsking] = useState<Transition | null>(null);
  const [answer, setAnswer] = useState('');
  const [moveError, setMoveError] = useState<string | null>(null);
  const readOnly = useReadOnly();
  const [error, setError] = useState<string | null>(null);

  const column = board.columns.find(c => c.id === item.columnId);
  const moves = movesFrom(board, item.columnId);
  const own = ownMovePhrase(board, item.columnId);
  const access = accessPhrase(column);
  const milestone = milestones.find(m => m.id === item.milestoneId);
  const itsGoals = goals.filter(g => item.goalIds.includes(g.id));
  const approved = item.approvedAt !== null;
  const nameOf = (id: string) =>
    board.columns.find(c => c.id === id)?.name ?? '';

  async function moveAlong(transition: Transition, form?: string) {
    setMoveError(null);
    try {
      const result = await move.mutateAsync({
        taskId: task.id,
        number: item.number,
        transitionId: transition.id,
        ...(form !== undefined && {form}),
      });
      if (result.failure) {
        setMoveError(
          result.moved
            ? `After ${transition.name}: ${result.failure.message}`
            : `${transition.name} refused: ${result.failure.message}`,
        );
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
            · {statusPhrase(line, column)}
          </span>
        </Flash>
        <p className="flex items-center gap-6 text-small text-faint">
          <Icon icon={ACCESS_ICONS[access.kind]} size={12} />
          {access.text}
        </p>
      </Property>
      <WorkItemContext item={item} columns={board.columns} feeds={feeds} />
      <Property label="Move to">
        {readOnly ? (
          <p className="text-small text-faint">
            Nothing moves while the task is cancelled
          </p>
        ) : moves.length === 0 ? (
          <p className="text-small text-faint">Nothing you move from here</p>
        ) : (
          <div className="flex flex-wrap gap-6">
            {moves.map(transition => (
              <Button
                key={transition.id}
                onClick={() => {
                  if (transition.formLabel === null)
                    return moveAlong(transition);
                  setAnswer('');
                  setAsking(transition);
                }}
              >
                {transition.name}
                <span className="text-small text-faint">
                  → {nameOf(transition.toColumnId)}
                </span>
              </Button>
            ))}
          </div>
        )}
        {asking && (
          <EditPanel
            label={`Move W${item.number} along ${asking.name}`}
            hint={`W${item.number} goes to ${nameOf(asking.toColumnId)}`}
            confirmLabel={asking.name}
            confirmDisabled={answer.trim() === ''}
            onConfirm={async () => {
              await moveAlong(asking, answer.trim());
              setAsking(null);
            }}
            onCancel={() => setAsking(null)}
          >
            <TextField
              label={asking.formLabel ?? ''}
              value={answer}
              onValueChange={setAnswer}
              multiline
              autoFocus
            />
          </EditPanel>
        )}
        {moveError && (
          <p role="alert" className="text-small text-failed">
            {moveError}
          </p>
        )}
        {own && !readOnly && (
          <p className="flex gap-6 text-small text-faint">
            <Icon icon={Bot} size={12} className="mt-2" />
            {own}
          </p>
        )}
      </Property>
      <Property label="Approval">
        <div className="flex items-center gap-8">
          <Flash
            value={approved}
            className={
              approved
                ? 'flex flex-1 items-center gap-6 text-body text-approved'
                : 'flex-1 text-body text-muted'
            }
          >
            {approved && (
              <Icon
                icon={Check}
                className="transition-[opacity,scale] duration-180 starting:scale-50 starting:opacity-0"
              />
            )}
            {approved ? 'Approved' : 'Not approved'}
          </Flash>
          {readOnly ? null : approved ? (
            <TextAction
              kind="link"
              icon={Undo2}
              onClick={() =>
                unapprove
                  .mutateAsync({taskId: task.id, number: item.number})
                  .catch(e => setError(messageOf(e)))
              }
            >
              Take back
            </TextAction>
          ) : (
            <TextAction
              kind="link"
              icon={Check}
              onClick={() =>
                approve
                  .mutateAsync({taskId: task.id, number: item.number})
                  .catch(e => setError(messageOf(e)))
              }
            >
              Approve
            </TextAction>
          )}
        </div>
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
