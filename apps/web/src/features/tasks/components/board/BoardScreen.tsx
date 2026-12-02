import {Link} from '@tanstack/react-router';
import {
  AddCard,
  Board,
  BoardLayout,
  type BoardColumnInfo,
  BoardToast,
  type BoardToastValue,
  cn,
  EmptyLayout,
  EmptyState,
  NewCard,
  type NewCardValue,
  TextAction,
  WindowCell,
} from '@tukod/ui';
import {ListChecks, Play, SquareKanban} from 'lucide-react';
import {useMemo, useRef, useState} from 'react';
import {useTask} from '../../api/tasks';
import {ScreenBar} from '@/components/layout/bar-slots';
import {messageOf, type Task, type Workflow} from '@/lib/api';
import {type Usage, usageOf} from '@/utils/context/usage';
import {
  useAddWorkItem,
  useBoard,
  useBoardItems,
  useWatchBoard,
  useGoals,
  useMilestones,
  useMoveChecks,
  useMoveWorkItem,
  useStartWorkItems,
  useTags,
} from '../../api/board';
import {lockedBy, ReadOnly} from '../../hooks/read-only';
import {useSessionFeeds} from '../../hooks/use-session-feeds';
import {
  type BoardFilters as Filters,
  cardsByColumn,
  type CardStatus,
  firstColumn,
  NO_FILTERS,
  numberOf,
  passes,
  refusalWords,
  shownColumns,
  statusOf,
  unstarted,
  workersOf,
} from '../../utils/board/board';
import {changesOf, totalOf} from '../../utils/board/changes';
import {itemLineOf, type OneLine, oneLineOf} from '../../utils/board/one-line';
import {logsOf, storyOf} from '../../utils/board/story';
import {BoardFilters} from './BoardFilters';
import {TaskBanner} from '../TaskBanner';
import {WorkItemCard} from './WorkItemCard';

/**
 * A task's board: its columns of work items, which the person can drag to
 * any column; the workflow's Before item moved chains may refuse a move. A
 * cancelled or approved task's board can only be read: nothing on it glows,
 * asks, moves, starts or is added, and a cancelled one dims under its
 * banner.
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
  /** Its story's line, before what the board says of it. */
  line: OneLine | null;
  status: CardStatus;
  diff: {added: number; removed: number};
  /** How full its agents' context last was, by the latest total they gave. */
  context: Usage | null;
}

/** A move of a work item the workflow refused, until it moves again. */
interface Refusal {
  text: string;
  id: string;
  /** The column it was in, and snapped back to. */
  columnId: string | null;
}

/** The card picked up, and which columns would refuse it, once tukod says. */
interface Picked {
  number: number;
  /** Why each column would refuse it, by id; `null` until tukod answers. */
  checks: Record<string, string | null> | null;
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
  const moveChecks = useMoveChecks(task.id);
  const start = useStartWorkItems(task);
  const add = useAddWorkItem(task);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [refusals, setRefusals] = useState<Record<number, Refusal>>({});
  const [errors, setErrors] = useState<Record<number, string>>({});
  const [toast, setToast] = useState<BoardToastValue | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const pickups = useRef(0);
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
              status: statusOf(itemLineOf(item, line)),
              diff: totalOf(changesOf(story.events, item.worktreePath)),
              context: usageOf(story.events),
            },
          ];
        }),
      ),
    [items, feeds],
  );
  const statuses = useMemo(
    () => new Map([...views].map(([n, view]) => [n, view.status])),
    [views],
  );
  const workers = useMemo(() => workersOf(board), [board]);

  const byNumber = new Map(items.map(item => [item.number, item]));
  const tagName = new Map(tags.map(tag => [tag.id, tag.name]));
  const nameOf = (id: string) =>
    board.columns.find(c => c.id === id)?.name ?? id;
  const first = firstColumn(board.columns);
  const columns = shownColumns(board.columns, filters);
  const shown = items.filter(item =>
    passes(item, statuses.get(item.number) ?? 'idle', filters),
  );
  const startable = unstarted(board.columns, items);
  const nextNumber = Math.max(0, ...items.map(i => i.number)) + 1;
  const info: BoardColumnInfo[] = columns.map(column => {
    const agent = workers.get(column.id);
    return {
      id: column.id,
      name: column.name,
      color: column.color,
      worker:
        agent === undefined ? {kind: 'you'} : {kind: 'agent', name: agent},
    };
  });
  // While a card is up, the columns that would refuse it, in the chip's words.
  const refused: Record<string, string> = {};
  for (const [id, reason] of Object.entries(picked?.checks ?? {})) {
    if (reason !== null && picked) {
      refused[id] = refusalWords(picked.number, nameOf(id), reason).chip;
    }
  }

  const forget = <T,>(old: Record<number, T>, number: number) => {
    const {[number]: _gone, ...rest} = old;
    return rest;
  };

  function pickUp(key: string): void {
    const number = numberOf(key);
    const pickup = ++pickups.current;
    setPicked({number, checks: null});
    setErrors(old => forget(old, number));
    moveChecks(number).then(
      checks =>
        setPicked(old =>
          old?.number === number && pickups.current === pickup
            ? {number, checks}
            : old,
        ),
      // Without an answer nothing dims: the drop still asks.
      () => {},
    );
  }

  async function dropped(key: string, from: string, to: string): Promise<void> {
    setPicked(null);
    // A column keeps the board's order: only moving to another counts.
    if (from === to) return;
    const number = numberOf(key);
    setRefusals(old => forget(old, number));
    try {
      const result = await move.mutateAsync({taskId: task.id, number, to});
      if (!result.moved && result.refusal !== null) {
        const words = refusalWords(number, nameOf(to), result.refusal);
        const id = `refused-${number}-${Date.now()}`;
        setRefusals(old => ({
          ...old,
          [number]: {text: words.line, id, columnId: result.columnId},
        }));
        setToast({
          id,
          text: words.toast,
          note: `refused by ${board.workflow.name}`,
        });
      }
    } catch (error) {
      setErrors(old => ({...old, [number]: messageOf(error)}));
    }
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

  const locked = lockedBy(task);
  const cancelled = locked === 'cancelled';
  return (
    <ReadOnly value={locked}>
      <ScreenBar
        cells={
          <WindowCell
            icon={Play}
            label="Start"
            tone="accent"
            disabled={locked !== null || startable.length === 0}
            // A locked task's Start is off, and fainter than one with nothing to start.
            {...(locked !== null && {className: 'data-disabled:opacity-30'})}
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
          onMove={(_value, {key, from, to}) => void dropped(key, from, to)}
          onPickUp={pickUp}
          onPutDown={() => setPicked(null)}
          refused={refused}
          locked={locked !== null}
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
            const error = errors[item.number];
            return (
              <>
                <WorkItemCard
                  projectId={projectId}
                  taskId={task.id}
                  item={item}
                  line={view?.line ?? null}
                  // Until it moves on from where it snapped back to.
                  refused={
                    refusal && refusal.columnId === item.columnId
                      ? refusal
                      : null
                  }
                  diff={view?.diff ?? {added: 0, removed: 0}}
                  context={view?.context ?? null}
                  tags={item.tagIds.flatMap(id => tagName.get(id) ?? [])}
                />
                {error && (
                  <p role="alert" className="px-4 pt-6 text-small text-failed">
                    {error}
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
            locked === null &&
            column === first?.id &&
            items.length > 0 &&
            adder()
          }
        />
        {/* The toast, at the board's bottom centre, 28 up, kept in view. */}
        <div className="pointer-events-none sticky bottom-14 z-10 h-0">
          <div className="pointer-events-auto absolute bottom-14 left-1/2 w-max max-w-[90%] -translate-x-1/2">
            <BoardToast toast={toast} onClose={() => setToast(null)} />
          </div>
        </div>
      </BoardLayout>
    </ReadOnly>
  );
}
