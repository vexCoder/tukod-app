import {ColumnMark, EmptyState, Icon, ListGroup, ListLayout} from '@tukod/ui';
import {Archive, Rows3} from 'lucide-react';
import {useState} from 'react';
import {LiveLogins} from '@/components/live-logins/LiveLogins';
import {useNow} from '@/hooks/use-now';
import type {BoardTask, Workflow} from '@/lib/api';
import {useBoard, useBoardTasks, useWatchBoard} from '../../api/board';
import {useFilters} from '../../hooks/use-filters';
import {useMoves} from '../../hooks/use-moves';
import {
  archivedTasks,
  passes,
  shownColumns,
  tasksByColumn,
} from '../../utils/board/board';
import {BoardBar} from '../board/BoardBar';
import {NoBoard} from '../board/NoBoard';
import {NoTasks} from '../board/NoTasks';
import {TaskRow} from './TaskRow';

/**
 * The project's tasks as a list: the board's, with its filters, by column,
 * then the archived ones, folded at first.
 */
export function ListScreen({projectId}: {projectId: string}) {
  const {data: board} = useBoard(projectId);
  if (board === null) {
    return <NoBoard projectId={projectId} title="List" icon={Rows3} />;
  }
  return <TaskList projectId={projectId} board={board} />;
}

function TaskList({projectId, board}: {projectId: string; board: Workflow}) {
  useWatchBoard(projectId);
  const {data: tasks} = useBoardTasks(projectId);
  const [filters, setFilters] = useFilters(projectId, board.columns);
  const [notice, setNotice] = useState<string | null>(null);
  const moves = useMoves(projectId, board);
  const now = useNow();
  const groups = tasksByColumn(
    shownColumns(board.columns, filters),
    tasks.filter(task => task.archivedAt === null && passes(task, filters)),
  );
  const archived = archivedTasks(tasks, filters);
  const count = groups.reduce(
    (sum, group) => sum + group.tasks.length,
    archived.length,
  );
  const row = (task: BoardTask) => (
    <TaskRow
      key={task.id}
      task={task}
      board={board}
      now={now}
      onMove={to => void moves.move(task, to)}
      refused={moves.refusedOf(task)}
      error={moves.errorOf(task)}
    />
  );

  return (
    <>
      <BoardBar
        title="List"
        count={count}
        projectId={projectId}
        board={board}
        tasks={tasks}
        filters={filters}
        onFiltersChange={setFilters}
        onError={setNotice}
      />
      <LiveLogins projectId={projectId} />
      <ListLayout
        notice={notice}
        empty={
          count === 0 &&
          (tasks.length === 0 ? (
            <NoTasks projectId={projectId} />
          ) : (
            <EmptyState icon={Rows3} title="Nothing to show">
              No task passes the filters. Cancelled ones show once Cancelled is
              picked under Status.
            </EmptyState>
          ))
        }
      >
        {groups.map(({column, tasks: inColumn}) => (
          <ListGroup
            key={column.id}
            icon={<ColumnMark color={column.color} decorative />}
            title={column.name}
            count={inColumn.length}
          >
            {inColumn.map(row)}
          </ListGroup>
        ))}
        {archived.length > 0 && (
          <ListGroup
            icon={<Icon icon={Archive} className="text-faint" />}
            title="Archived"
            count={archived.length}
            defaultOpen={false}
          >
            {archived.map(row)}
          </ListGroup>
        )}
      </ListLayout>
    </>
  );
}
