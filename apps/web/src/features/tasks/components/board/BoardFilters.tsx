import {Filter} from '@tukod/ui';
import type {BoardTask, Column} from '@/lib/api';
import type {BoardFilters as Filters} from '@/stores/task-filters';
import {CARD_STATUSES, cardStatusOf} from '../../utils/board/board';
import {typeOptions} from '../../utils/board/filters';

export interface BoardFiltersProps {
  columns: readonly Column[];
  tasks: readonly BoardTask[];
  value: Filters;
  onValueChange: (value: Filters) => void;
}

/** The window bar's filters on a board: columns, type and status. */
export function BoardFilters({
  columns,
  tasks,
  value,
  onValueChange,
}: BoardFiltersProps) {
  return (
    <>
      <Filter
        label="Columns"
        options={columns.map(column => ({
          value: column.id,
          label: column.name,
          count: tasks.filter(t => t.columnId === column.id).length,
        }))}
        value={value.columns}
        onValueChange={ids => onValueChange({...value, columns: ids})}
      />
      <Filter
        label="Type"
        options={typeOptions(tasks)}
        value={value.types}
        onValueChange={types => onValueChange({...value, types})}
      />
      <Filter
        label="Status"
        options={CARD_STATUSES.map(status => ({
          ...status,
          count: tasks.filter(t => cardStatusOf(t) === status.value).length,
        }))}
        value={value.statuses}
        onValueChange={picked =>
          onValueChange({
            ...value,
            statuses: CARD_STATUSES.map(s => s.value).filter(s =>
              picked.includes(s),
            ),
          })
        }
      />
    </>
  );
}
