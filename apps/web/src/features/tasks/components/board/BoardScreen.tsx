import {Link} from '@tanstack/react-router';
import {
  AddCard,
  Board,
  BoardLayout,
  type BoardColumnInfo,
  cn,
  EditPanel,
  EmptyLayout,
  EmptyState,
  NewCard,
  type NewCardValue,
  TextAction,
  TextField,
  WindowCell,
} from '@tukod/ui';
import {ListChecks, Play, SquareKanban} from 'lucide-react';
import {useMemo, useState} from 'react';
import {useTask} from '../../api/tasks';
import {ScreenBar} from '@/components/layout/bar-slots';
import {messageOf, type Task, type Transition, type Workflow} from '@/lib/api';
import {type Usage, usageOf} from '@/utils/context/usage';
import {
  useAddWorkItem,
  useBoard,
  useBoardItems,
  useWatchBoard,
  useGoals,
  useMilestones,
  useMoveWorkItem,
  useStartWorkItems,
  useTags,
} from '../../api/board';
import {ReadOnly} from '../../hooks/read-only';
import {useSessionFeeds} from '../../hooks/use-session-feeds';
import {
  AGENT,
  type BoardFilters as Filters,
  cardsByColumn,
  type CardStatus,
  firstColumn,
  moveBetween,
  NO_FILTERS,
  numberOf,
  passes,
  shownColumns,
  statusOf,
  unstarted,
} from '../../utils/board/board';
import {changesOf, totalOf} from '../../utils/board/changes';
import {type OneLine, oneLineOf} from '../../utils/board/one-line';
import {logsOf, storyOf} from '../../utils/board/story';
import {BoardFilters} from './BoardFilters';
import {TaskBanner} from '../TaskBanner';
import {WorkItemCard} from './WorkItemCard';

/**
 * A task's board: its columns of work items, moved along its transitions. A
 * cancelled task's board can only be read: dimmed under its banner, nothing
 * on it glows, asks, moves, starts or is added.
 */
export function BoardScreen({
  projectId,
  taskId,
}: {
  projectId: string;
  taskId: string;
}) {
  const {data: task} = useTask(taskId);
  const {data: board} = useBoard(taskId);
  if (task === null) {
    return (
      <EmptyLayout>
        <EmptyState icon={SquareKanban} title="This task is gone">
          It was removed, or its link is from somewhere else.
        </EmptyState>
      </EmptyLayout>
    );
  }
  if (board === null) {
    return (
      <EmptyLayout>
        <EmptyState icon={SquareKanban} title="This task has no board">
          Its board was never made.
        </EmptyState>
      </EmptyLayout>
    );
  }
  return <TaskBoard projectId={projectId} task={task} board={board} />;
}

/** What the board knows of a work item from its sessions' stories. */
interface ItemView {
  line: OneLine | null;
  status: CardStatus;
  diff: {added: number; removed: number};
  /** How full its agents' context last was, by the latest total they gave. */
  context: Usage | null;
}

/** A move along a transition that asks something first, waiting for the answer. */
interface Asking {
  number: number;
  /** The column it moves from, where the question shows. */
  from: string;
  transition: Transition;
}

function TaskBoard({
  projectId,
  task,
  board,
}: {
  projectId: string;
  task: Task;
  board: Workflow;
}) {
  useWatchBoard(task);
  const {data: items} = useBoardItems(task.id);
  const {data: milestones} = useMilestones(task.id);
  const {data: goals} = useGoals(task.id);
  const {data: tags} = useTags(projectId);
  const {feeds, listeners} = useSessionFeeds(
    items.flatMap(item => item.sessions.map(s => s.id)),
  );
  const move = useMoveWorkItem(task);
  const start = useStartWorkItems(task);
  const add = useAddWorkItem(task);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [refusals, setRefusals] = useState<Record<number, string>>({});
  const [asking, setAsking] = useState<Asking | null>(null);
  const [answer, setAnswer] = useState('');
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [notStarted, setNotStarted] = useState<string[]>([]);

  const views = useMemo(
    () =>
      new Map<number, ItemView>(
        items.map(item => {
          const story = storyOf(logsOf(item, feeds));
          const line = oneLineOf({
            events: story.events,
            statuses: item.sessions.map(s => s.status),
          });
          return [
            item.number,
            {
              line,
              status: statusOf(line),
              diff: totalOf(changesOf(story.events, task.worktreePath)),
              context: usageOf(story.events),
            },
          ];
        }),
      ),
    [items, feeds, task.worktreePath],
  );
  const statuses = useMemo(
    () => new Map([...views].map(([n, view]) => [n, view.status])),
    [views],
  );

  const byNumber = new Map(items.map(item => [item.number, item]));
  const tagName = new Map(tags.map(tag => [tag.id, tag.name]));
  const first = firstColumn(board.columns);
  const columns = shownColumns(board.columns, filters);
  const shown = items.filter(item =>
    passes(item, statuses.get(item.number) ?? 'idle', filters),
  );
  const startable = unstarted(board.columns, items);
  const nextNumber = Math.max(0, ...items.map(i => i.number)) + 1;
  const info: BoardColumnInfo[] = columns.map(column => ({
    id: column.id,
    name: column.name,
    color: column.color,
    worker:
      column.kind === 'agent' ? {kind: 'agent', name: AGENT} : {kind: 'you'},
  }));

  const refuse = (number: number, message: string | null) =>
    setRefusals(old => {
      const {[number]: _old, ...rest} = old;
      return message === null ? rest : {...rest, [number]: message};
    });

  async function moveAlong(
    number: number,
    transition: Transition,
    form?: string,
  ): Promise<void> {
    refuse(number, null);
    try {
      const result = await move.mutateAsync({
        taskId: task.id,
        number,
        transitionId: transition.id,
        ...(form !== undefined && {form}),
      });
      if (result.failure) {
        refuse(
          number,
          result.moved
            ? `After ${transition.name}: ${result.failure.message}`
            : `${transition.name} refused: ${result.failure.message}`,
        );
      }
    } catch (error) {
      refuse(number, messageOf(error));
    }
  }

  function dropped(key: string, from: string, to: string): void {
    // A column keeps the board's order: only moving to another counts.
    if (from === to) return;
    const transition = moveBetween(board, from, to);
    if (!transition) return;
    const number = numberOf(key);
    if (transition.formLabel !== null) {
      setAnswer('');
      setAsking({number, from, transition});
      return;
    }
    void moveAlong(number, transition);
  }

  async function startAll(): Promise<void> {
    setNotStarted([]);
    try {
      const results = await start.mutateAsync({
        taskId: task.id,
        numbers: startable,
      });
      setNotStarted(
        results
          .filter(r => !r.started || r.reason !== null)
          .map(r => `W${r.number}: ${r.reason ?? 'It didn’t start.'}`),
      );
    } catch (error) {
      setNotStarted([messageOf(error)]);
    }
  }

  async function addItem(card: NewCardValue): Promise<void> {
    setAddError(null);
    try {
      await add.mutateAsync({
        taskId: task.id,
        title: card.title,
        description: card.description,
        milestone: card.milestoneId === null ? null : Number(card.milestoneId),
        goals: card.goalIds.map(Number),
        tagIds: card.tagIds,
      });
      setAdding(false);
    } catch (error) {
      setAddError(messageOf(error));
    }
  }

  function question(column: string) {
    if (asking?.from !== column) return null;
    const {number, transition} = asking;
    const to = board.columns.find(c => c.id === transition.toColumnId);
    return (
      <EditPanel
        label={`Move W${number} along ${transition.name}`}
        hint={`W${number} goes to ${to?.name ?? 'its column'}`}
        confirmLabel={transition.name}
        confirmDisabled={answer.trim() === ''}
        onConfirm={async () => {
          await moveAlong(number, transition, answer.trim());
          setAsking(null);
        }}
        onCancel={() => setAsking(null)}
      >
        {/* The panel says where it moves; the field asks only what it needs. */}
        <TextField
          label={transition.formLabel ?? ''}
          hideLabel
          placeholder={transition.formLabel ?? undefined}
          value={answer}
          onValueChange={setAnswer}
          multiline
          autoFocus
        />
      </EditPanel>
    );
  }

  function adder() {
    if (!adding) {
      return (
        <AddCard
          onClick={() => {
            setAddError(null);
            setAdding(true);
          }}
        />
      );
    }
    return (
      <div className="flex flex-col gap-6">
        <NewCard
          number={nextNumber}
          milestones={milestones.map(m => ({
            id: String(m.number),
            mark: `M${m.number}`,
            label: m.title,
          }))}
          goals={[...goals]
            .sort((a, b) => a.number - b.number)
            .map(g => ({
              id: String(g.number),
              mark: `G${g.number}`,
              label: g.text,
            }))}
          tags={tags.map(tag => ({id: tag.id, label: tag.name}))}
          onAdd={addItem}
          onCancel={() => setAdding(false)}
        />
        {addError && (
          <p role="alert" className="px-4 text-small text-failed">
            {addError}
          </p>
        )}
      </div>
    );
  }

  const cancelled = task.cancelledAt !== null;
  return (
    <ReadOnly value={cancelled}>
      <ScreenBar
        cells={
          <WindowCell
            icon={Play}
            label="Start"
            tone="accent"
            disabled={cancelled || startable.length === 0}
            // A cancelled task's Start is off, and fainter than one with nothing to start.
            {...(cancelled && {className: 'data-disabled:opacity-30'})}
            onClick={startAll}
          />
        }
      >
        <BoardFilters
          columns={board.columns}
          tags={tags}
          milestones={milestones}
          items={items}
          statuses={statuses}
          value={filters}
          onValueChange={setFilters}
        />
      </ScreenBar>
      {listeners}
      <BoardLayout
        banner={<TaskBanner task={task} className="px-16" />}
        notice={notStarted}
      >
        <Board
          columns={info}
          value={cardsByColumn(columns, shown)}
          onMove={(_value, {key, from, to}) => dropped(key, from, to)}
          locked={cancelled}
          canMove={(key, column) => {
            const from = byNumber.get(numberOf(key))?.columnId ?? null;
            return (
              from === column || moveBetween(board, from, column) !== undefined
            );
          }}
          // A cancelled task's board dims as it is cancelled, and comes back
          // the same way as it is restored (slow).
          className={cn(
            'transition-opacity duration-260',
            cancelled && 'opacity-55',
          )}
          cardLabel={key => byNumber.get(numberOf(key))?.title}
          renderCard={key => {
            const item = byNumber.get(numberOf(key));
            if (!item) return null;
            const view = views.get(item.number);
            const refusal = refusals[item.number];
            return (
              <>
                <WorkItemCard
                  projectId={projectId}
                  taskId={task.id}
                  item={item}
                  line={view?.line ?? null}
                  diff={view?.diff ?? {added: 0, removed: 0}}
                  context={view?.context ?? null}
                  tags={item.tagIds.flatMap(id => tagName.get(id) ?? [])}
                />
                {refusal && (
                  <p role="alert" className="px-4 pt-6 text-small text-failed">
                    {refusal}
                  </p>
                )}
              </>
            );
          }}
          empty={column =>
            items.length === 0 && column === first?.id ? (
              <EmptyState
                size="column"
                icon={ListChecks}
                title="No work items yet"
                action={
                  <TextAction
                    kind="link"
                    render={
                      <Link
                        to="/projects/$projectId/tasks/$taskId/plan"
                        params={{projectId, taskId: task.id}}
                      />
                    }
                  >
                    Open the plan
                  </TextAction>
                }
              >
                The plan’s work items land here once you add them.
              </EmptyState>
            ) : null
          }
          footer={column =>
            cancelled ? null : (
              <>
                {question(column)}
                {column === first?.id && items.length > 0 && adder()}
              </>
            )
          }
        />
      </BoardLayout>
    </ReadOnly>
  );
}
