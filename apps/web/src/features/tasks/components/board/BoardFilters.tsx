import {Filter} from '@tukod/ui';
import type {BoardWorkItem, Column, Milestone, Tag} from '@/lib/api';
import {
  type BoardFilters as Filters,
  CARD_STATUSES,
  type CardStatus,
  NO_MILESTONE,
} from '../../utils/board/board';

export interface BoardFiltersProps {
  columns: readonly Column[];
  tags: readonly Tag[];
  milestones: readonly Milestone[];
  items: readonly BoardWorkItem[];
  /** Each work item's status, by number. */
  statuses: ReadonlyMap<number, CardStatus>;
  value: Filters;
  onValueChange: (value: Filters) => void;
}

/** The window bar's filters on a board: tags, columns, milestone and status. */
export function BoardFilters({
  columns,
  tags,
  milestones,
  items,
  statuses,
  value,
  onValueChange,
}: BoardFiltersProps) {
  const count = (test: (item: BoardWorkItem) => boolean) =>
    items.filter(test).length;
  return (
    <div className="flex items-center gap-8">
      <Filter
        label="Tags"
        options={tags.map(tag => ({
          value: tag.id,
          label: tag.name,
          count: count(i => i.tagIds.includes(tag.id)),
        }))}
        value={value.tags}
        onValueChange={tagIds => onValueChange({...value, tags: tagIds})}
      />
      <Filter
        label="Columns"
        options={columns.map(column => ({
          value: column.id,
          label: column.name,
          count: count(i => i.columnId === column.id),
        }))}
        value={value.columns}
        onValueChange={ids => onValueChange({...value, columns: ids})}
      />
      <Filter
        label="Milestone"
        options={[
          ...milestones.map(m => ({
            value: m.id,
            label: `M${m.number} ${m.title}`,
            count: count(i => i.milestoneId === m.id),
          })),
          {
            value: NO_MILESTONE,
            label: 'No milestone',
            count: count(i => i.milestoneId === null),
          },
        ]}
        value={value.milestones}
        onValueChange={ids => onValueChange({...value, milestones: ids})}
      />
      <Filter
        label="Status"
        options={CARD_STATUSES.map(status => ({
          ...status,
          count: count(i => statuses.get(i.number) === status.value),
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
    </div>
  );
}
