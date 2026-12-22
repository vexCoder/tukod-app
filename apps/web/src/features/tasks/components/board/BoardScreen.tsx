import {
  AddCard,
  Board,
  type BoardColumnInfo,
  BoardLayout,
  BoardToast,
  type BoardToastValue,
  Button,
  EmptyLayout,
  EmptyState,
  PageTitle,
} from '@tukod/ui';
import {ListChecks, Plus, SquareKanban} from 'lucide-react';
import {useRef, useState} from 'react';
import {ScreenBar} from '@/components/layout/bar-slots';
import {messageOf, type Workflow} from '@/lib/api';
import {useDialogs} from '@/stores/dialogs';
import {
  useBoard,
  useBoardTasks,
  useMoveChecks,
  useMoveTask,
  useWatchBoard,
} from '../../api/board';
import {useApproval} from '../../hooks/use-approval';
import {
  type BoardFilters as Filters,
  cardsByColumn,
  firstColumn,
  NO_FILTERS,
  passes,
  readerOf,
  type Refused,
  refusalWords,
  shownColumns,
} from '../../utils/board/board';
import {BoardFilters} from './BoardFilters';
import {TaskCard} from './TaskCard';
import {WorkflowPicker} from './WorkflowPicker';

/**
 * The project's board: its tasks in the workflow's columns, which the
 * person drags. A task starts as it moves to In progress and is approved as
 * it moves to a done column, which asks first; the workflow may refuse a
 * move.
 */
export function BoardScreen({projectId}: {projectId: string}) {
  const {data: board} = useBoard(projectId);
  if (board === null) return <NoBoard projectId={projectId} />;
  return <ProjectBoard projectId={projectId} board={board} />;
}

/** The project's workflow is gone: it picks another. */
function NoBoard({projectId}: {projectId: string}) {
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <ScreenBar>
        <PageTitle title="Board" />
      </ScreenBar>
      <EmptyLayout>
        <EmptyState
          icon={SquareKanban}
          title="No workflow yet"
          action={
            <WorkflowPicker
              projectId={projectId}
              value={null}
              onError={setError}
            />
          }
        >
          {error ?? 'The board’s columns come from a workflow. Pick one.'}
        </EmptyState>
      </EmptyLayout>
    </>
  );
}

/** A move of a task the workflow refused, until it moves again. */
interface Refusal extends Refused {
  /** The column it was in, and snapped back to. */
  columnId: string | null;
}

/** The card picked up, and which columns would refuse it, once tukod says. */
interface Picked {
  taskId: string;
  /** Why each column would refuse it, by id; `null` until tukod answers. */
  checks: Record<string, string | null> | null;
}

function ProjectBoard({
  projectId,
  board,
}: {
  projectId: string;
  board: Workflow;
}) {
  useWatchBoard(projectId);
  const {data: tasks} = useBoardTasks(projectId);
  const move = useMoveTask(projectId);
  const moveChecks = useMoveChecks();
  const openNewTask = useDialogs(s => s.openNewTask);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [refusals, setRefusals] = useState<Record<string, Refusal>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<BoardToastValue | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const pickups = useRef(0);
  const approval = useApproval(projectId);

  const byId = new Map(tasks.map(task => [task.id, task]));
  const nameOf = (id: string) =>
    board.columns.find(c => c.id === id)?.name ?? id;
  const columns = shownColumns(board.columns, filters);
  const first = firstColumn(board.columns);
  const shown = tasks.filter(task => passes(task, filters));
  const info: BoardColumnInfo[] = columns.map(column => {
    const agent = readerOf(column, board.agents);
    return {
      id: column.id,
      name: column.name,
      color: column.color,
      ...(agent !== null && {worker: {kind: 'agent', name: agent}}),
    };
  });
  // While a card is up, the columns that would refuse it, in the chip's words.
  const refused: Record<string, string> = {};
  for (const [id, reason] of Object.entries(picked?.checks ?? {})) {
    if (reason !== null && picked) {
      const key = byId.get(picked.taskId)?.key ?? '';
      refused[id] = refusalWords(key, nameOf(id), reason).chip;
    }
  }

  const forget = <T,>(old: Record<string, T>, id: string) => {
    const {[id]: _gone, ...rest} = old;
    return rest;
  };

  function pickUp(taskId: string): void {
    const pickup = ++pickups.current;
    setPicked({taskId, checks: null});
    setErrors(old => forget(old, taskId));
    moveChecks(taskId).then(
      checks =>
        setPicked(old =>
          old?.taskId === taskId && pickups.current === pickup
            ? {taskId, checks}
            : old,
        ),
      // Without an answer nothing dims: the drop still asks.
      () => {},
    );
  }

  async function dropped(
    taskId: string,
    from: string,
    to: string,
  ): Promise<void> {
    setPicked(null);
    const task = byId.get(taskId);
    // A column keeps the board's order: only moving to another counts.
    if (from === to || !task) return;
    setRefusals(old => forget(old, taskId));
    const column = board.columns.find(c => c.id === to);
    if (column?.category === 'done') {
      approval.ask(task, column);
      return;
    }
    try {
      const result = await move.mutateAsync({taskId, to});
      if (!result.moved && result.refusal !== null) {
        const words = refusalWords(task.key, nameOf(to), result.refusal);
        const id = `refused-${taskId}-${Date.now()}`;
        setRefusals(old => ({
          ...old,
          [taskId]: {text: words.line, id, columnId: result.columnId},
        }));
        setToast({
          id,
          text: words.toast,
          note: `refused by ${board.workflow.name}`,
        });
      }
    } catch (error) {
      setErrors(old => ({...old, [taskId]: messageOf(error)}));
    }
  }

  return (
    <>
      <ScreenBar>
        <PageTitle title="Board" count={shown.length}>
          <BoardFilters
            columns={board.columns}
            tasks={tasks}
            value={filters}
            onValueChange={setFilters}
          />
          <WorkflowPicker
            projectId={projectId}
            value={board.workflow.id}
            onError={setNotice}
          />
        </PageTitle>
      </ScreenBar>
      <BoardLayout notice={notice}>
        <Board
          columns={info}
          value={cardsByColumn(columns, shown)}
          onMove={(_value, {key, from, to}) => void dropped(key, from, to)}
          onPickUp={pickUp}
          onPutDown={() => setPicked(null)}
          refused={refused}
          // A cancelled or approved task stays where it is.
          canMove={(id, column) => {
            const task = byId.get(id);
            return (
              task !== undefined &&
              (column === task.columnId ||
                (task.cancelledAt === null && task.approvedAt === null))
            );
          }}
          cardLabel={id => byId.get(id)?.title}
          renderCard={id => {
            const task = byId.get(id);
            if (!task) return null;
            const refusal = refusals[id];
            return (
              <TaskCard
                task={task}
                agents={board.agents}
                // Until it moves on from where it snapped back to.
                refused={
                  refusal && refusal.columnId === task.columnId ? refusal : null
                }
                error={errors[id] ?? null}
              />
            );
          }}
          empty={column =>
            tasks.length === 0 && column === first?.id ? (
              <EmptyState
                size="column"
                icon={ListChecks}
                title="No tasks yet"
                action={
                  <Button
                    kind="primary"
                    icon={Plus}
                    onClick={() => openNewTask(projectId)}
                  >
                    New task
                  </Button>
                }
              >
                Add one, or ask Claude in the chat to plan it with you.
              </EmptyState>
            ) : null
          }
          footer={column =>
            column === first?.id &&
            tasks.length > 0 && (
              <AddCard onClick={() => openNewTask(projectId)} />
            )
          }
        />
        {/* The toast, at the board's bottom centre, 28 up, kept in view. */}
        <div className="pointer-events-none sticky bottom-14 z-10 h-0">
          <div className="pointer-events-auto absolute bottom-14 left-1/2 w-max max-w-[90%] -translate-x-1/2">
            <BoardToast toast={toast} onClose={() => setToast(null)} />
          </div>
        </div>
      </BoardLayout>
      {approval.dialog}
    </>
  );
}
