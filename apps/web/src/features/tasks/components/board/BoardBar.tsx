import {PageTitle} from '@tukod/ui';
import {ScreenBar} from '@/components/layout/bar-slots';
import type {BoardTask, Workflow} from '@/lib/api';
import type {BoardFilters as Filters} from '@/stores/task-filters';
import {BoardFilters} from './BoardFilters';
import {WorkflowPicker} from './WorkflowPicker';

export interface BoardBarProps {
  /** The page's, like `Board`. */
  title: string;
  /** How many tasks show. */
  count: number;
  projectId: string;
  board: Workflow;
  tasks: readonly BoardTask[];
  filters: Filters;
  onFiltersChange: (filters: Filters) => void;
  /** Why it couldn't switch workflows; `null` as it tries again. */
  onError: (message: string | null) => void;
}

/** The window bar of the project's board and of its list: the filters and the workflow. */
export function BoardBar({
  title,
  count,
  projectId,
  board,
  tasks,
  filters,
  onFiltersChange,
  onError,
}: BoardBarProps) {
  return (
    <ScreenBar>
      <PageTitle title={title} count={count}>
        <BoardFilters
          columns={board.columns}
          tasks={tasks}
          value={filters}
          onValueChange={onFiltersChange}
        />
        <WorkflowPicker
          projectId={projectId}
          value={board.workflow.id}
          onError={onError}
        />
      </PageTitle>
    </ScreenBar>
  );
}
