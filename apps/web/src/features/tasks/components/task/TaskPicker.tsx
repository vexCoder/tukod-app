import {ChipPicker, ColumnMark, TaskChip} from '@tukod/ui';
import {useTasks} from '@/api/tasks';
import type {Task} from '@/lib/api';
import {useBoard} from '../../api/board';
import {asTag, taggable} from '../../utils/task/links';

export interface TaskPickerProps {
  task: Pick<Task, 'id' | 'projectId'>;
  /** The tasks it needs first, by id. */
  value: string[];
  onValueChange: (value: string[]) => void;
}

/** The tasks that must be done before this one, each with its ×, and a + to add more. */
export function TaskPicker({task, value, onValueChange}: TaskPickerProps) {
  const {data: tasks} = useTasks(task.projectId);
  const {data: board} = useBoard(task.projectId);
  const columns = board?.columns ?? [];
  const idOf = (key: string) => tasks.find(t => t.key === key)?.id ?? key;
  return (
    <div role="group" aria-label="Needed first" className="flex flex-col gap-6">
      <span className="text-caption text-faint">Needed first</span>
      <ChipPicker
        value={value}
        onValueChange={onValueChange}
        add="Add a task it needs first"
        find="Find a task"
        wide
        choices={taggable(tasks, columns, task.id).map(
          ({key, title, color}) => ({
            id: idOf(key),
            label: `${key} ${title}`,
            row: (
              <span className="flex items-center gap-8">
                <ColumnMark color={color} decorative />
                <span className="w-48 shrink-0 font-mono text-small text-faint">
                  {key}
                </span>
                <span className="min-w-0 truncate">{title}</span>
              </span>
            ),
          }),
        )}
        chip={(id, onRemove) => {
          const needed = tasks.find(t => t.id === id);
          return needed ? (
            <TaskChip task={asTag(needed, columns)} onRemove={onRemove} />
          ) : null;
        }}
      />
    </div>
  );
}
