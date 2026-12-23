import {
  AddCard,
  Board,
  type BoardColumnInfo,
  BoardLayout,
  BoardToast,
} from '@tukod/ui';
import {SquareKanban} from 'lucide-react';
import {useRef, useState} from 'react';
import type {Workflow} from '@/lib/api';
import {LiveLogins} from '@/components/live-logins/LiveLogins';
import {useDialogs} from '@/stores/dialogs';
import {
  useBoard,
  useBoardTasks,
  useMoveChecks,
  useWatchBoard,
} from '../../api/board';
import {useFilters} from '../../hooks/use-filters';
import {lockedBy} from '../../hooks/read-only';
import {useMoves} from '../../hooks/use-moves';
import {
  cardsByColumn,
  firstColumn,
  passes,
  refusalWords,
  shownColumns,
} from '../../utils/board/board';
import {BoardBar} from './BoardBar';
import {NoBoard} from './NoBoard';
import {NoTasks} from './NoTasks';
import {TaskCard} from './TaskCard';

/**
 * The project's board: its tasks in the workflow's columns, which the
 * person drags. A task starts as it moves to In progress; the workflow may
 * refuse a move. An archived one is only in the list.
 */
export function BoardScreen({projectId}: {projectId: string}) {
  const {data: board} = useBoard(projectId);
  if (board === null) {
    return <NoBoard projectId={projectId} title="Board" icon={SquareKanban} />;
  }
  return <ProjectBoard projectId={projectId} board={board} />;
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
  const {data: all} = useBoardTasks(projectId);
  const tasks = all.filter(task => task.archivedAt === null);
  const moveChecks = useMoveChecks();
  const openNewTask = useDialogs(s => s.openNewTask);
  const [filters, setFilters] = useFilters(projectId, board.columns);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const pickups = useRef(0);
  const moves = useMoves(projectId, board);

  const byId = new Map(tasks.map(task => [task.id, task]));
  const nameOf = (id: string) =>
    board.columns.find(c => c.id === id)?.name ?? id;
  const columns = shownColumns(board.columns, filters);
  const first = firstColumn(board.columns);
  const shown = tasks.filter(task => passes(task, filters));
  const info: BoardColumnInfo[] = columns.map(({id, name, color}) => ({
    id,
    name,
    color,
  }));
  // While a card is up, the columns that would refuse it, in the chip's words.
  const refused: Record<string, string> = {};
  for (const [id, reason] of Object.entries(picked?.checks ?? {})) {
    if (reason !== null && picked) {
      const key = byId.get(picked.taskId)?.key ?? '';
      refused[id] = refusalWords(key, nameOf(id), reason).chip;
    }
  }

  function pickUp(taskId: string): void {
    const pickup = ++pickups.current;
    setPicked({taskId, checks: null});
    moves.forgetError(taskId);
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

  function dropped(taskId: string, to: string): void {
    setPicked(null);
    const task = byId.get(taskId);
    // A column keeps the board's order: only moving to another counts.
    if (task) void moves.move(task, to);
  }

  return (
    <>
      <BoardBar
        title="Board"
        count={shown.length}
        projectId={projectId}
        board={board}
        tasks={tasks}
        filters={filters}
        onFiltersChange={setFilters}
        onError={setNotice}
      />
      <LiveLogins projectId={projectId} />
      <BoardLayout
        notice={notice}
        toast={<BoardToast toast={moves.toast} onClose={moves.closeToast} />}
      >
        <Board
          columns={info}
          value={cardsByColumn(columns, shown)}
          onMove={(_value, {key, to}) => dropped(key, to)}
          onPickUp={pickUp}
          onPutDown={() => setPicked(null)}
          refused={refused}
          // One that can only be read stays where it is.
          canMove={(id, column) => {
            const task = byId.get(id);
            return (
              task !== undefined &&
              (column === task.columnId || lockedBy(task) === null)
            );
          }}
          cardLabel={id => byId.get(id)?.title}
          renderCard={id => {
            const task = byId.get(id);
            if (!task) return null;
            return (
              <TaskCard
                task={task}
                board={board}
                onMove={to => void moves.move(task, to)}
                refused={moves.refusedOf(task)}
                error={moves.errorOf(task)}
              />
            );
          }}
          empty={column =>
            tasks.length === 0 && column === first?.id ? (
              <NoTasks projectId={projectId} size="column" />
            ) : null
          }
          footer={column =>
            column === first?.id &&
            tasks.length > 0 && (
              <AddCard onClick={() => openNewTask(projectId)} />
            )
          }
        />
      </BoardLayout>
    </>
  );
}
