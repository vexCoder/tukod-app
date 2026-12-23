import type {Column} from '@/lib/api';
import {
  type BoardFilters,
  NO_FILTERS,
  useTaskFilters,
} from '@/stores/task-filters';

/**
 * The filters picked over the project's tasks, on its board and its list
 * alike, and a way to pick others. A column that is no longer there, as once
 * the project is on another workflow, is not picked.
 */
export function useFilters(
  projectId: string,
  columns: ReadonlyArray<Pick<Column, 'id'>>,
): [BoardFilters, (filters: BoardFilters) => void] {
  const picked = useTaskFilters(s => s.picked[projectId]) ?? NO_FILTERS;
  const pick = useTaskFilters(s => s.pick);
  return [
    {
      ...picked,
      columns: picked.columns.filter(id => columns.some(c => c.id === id)),
    },
    filters => pick(projectId, filters),
  ];
}
