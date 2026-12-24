import {Link} from '@tanstack/react-router';
import {ChipPicker, ColumnMark, Property, TaskChip} from '@tukod/ui';
import {useState} from 'react';
import {useTasks} from '@/api/tasks';
import {type BoardTask, messageOf, type Task} from '@/lib/api';
import {useBoard} from '../../api/board';
import {useTaskLinks, useUpdateTask} from '../../api/tasks';
import {useReadOnly} from '../../hooks/read-only';
import {asTag, taggable} from '../../utils/task/links';
import {Refusal} from './parts';

/** How many related tasks show before the rest are asked for. */
const SHOWN = 5;

/** A task as a chip that opens its page, and says where it is while hovered. */
export function LinkedTask({
  projectId,
  task,
  why,
  onRemove,
}: {
  projectId: string;
  task: Pick<Task, 'id' | 'key' | 'title' | 'columnId'>;
  /** Said after where it is, like what the two have in common. */
  why?: string;
  /** Shows an × that takes it off. */
  onRemove?: () => void;
}) {
  const {data: board} = useBoard(projectId);
  const columns = board?.columns ?? [];
  const column = columns.find(c => c.id === task.columnId);
  return (
    <TaskChip
      task={asTag(task, columns)}
      note={[column?.name, why].filter(Boolean).join(' · ')}
      render={
        <Link
          to="/projects/$projectId/tasks/$taskId"
          params={{projectId, taskId: task.id}}
        />
      }
      {...(onRemove && {onRemove})}
    />
  );
}

/** The tasks that must be done before this one, each with its ×, and a + to add more. */
export function Requires({
  task,
}: {
  task: Pick<BoardTask, 'id' | 'projectId' | 'needs'>;
}) {
  const {data: tasks} = useTasks(task.projectId);
  const {data: board} = useBoard(task.projectId);
  const update = useUpdateTask(task);
  const readOnly = useReadOnly();
  // As picked, until it is saved.
  const [picked, setPicked] = useState<string[] | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const {projectId} = task;
  const required = picked ?? task.needs;
  const chip = (id: string, onRemove?: () => void) => {
    const found = tasks.find(t => t.id === id);
    if (!found) return null;
    return (
      <LinkedTask
        key={id}
        projectId={projectId}
        task={found}
        {...(onRemove && {onRemove})}
      />
    );
  };

  async function save(needs: string[]): Promise<void> {
    setRefusal(null);
    setPicked(needs);
    try {
      await update.mutateAsync({id: task.id, needs});
    } catch (error) {
      setRefusal(messageOf(error));
    }
    // Another pick meanwhile shows until it is saved itself.
    setPicked(now => (now === needs ? null : now));
  }

  if (readOnly && required.length === 0) return null;
  return (
    <Property label="Requires">
      {readOnly ? (
        <div className="flex flex-wrap items-center gap-6">
          {required.map(id => chip(id))}
        </div>
      ) : (
        <ChipPicker
          value={required}
          onValueChange={next => void save(next)}
          chip={chip}
          add="Add a task it requires"
          words="Add task"
          find="Find a task"
          wide
          choices={taggable(tasks, board?.columns ?? [], task.id).map(
            ({key, title, color}) => ({
              id: tasks.find(t => t.key === key)?.id ?? key,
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
        />
      )}
      {refusal && <Refusal>{refusal}</Refusal>}
    </Property>
  );
}

/** The tasks this one has to do with, the closest first; why shows while one is hovered. */
export function Related({task}: {task: Pick<Task, 'id' | 'projectId'>}) {
  const {data: links} = useTaskLinks(task.id);
  const [all, setAll] = useState(false);
  const related = links?.related ?? [];
  if (related.length === 0) return null;
  const more = all ? 0 : related.length - SHOWN;
  return (
    <Property label="Related">
      <div className="flex flex-wrap items-center gap-6">
        {(all ? related : related.slice(0, SHOWN)).map(({why, ...linked}) => (
          <LinkedTask
            key={linked.id}
            projectId={task.projectId}
            task={linked}
            why={why}
          />
        ))}
        {more > 0 && (
          <button
            type="button"
            onClick={() => setAll(true)}
            className="cursor-default text-small text-faint outline-none hover:text-muted focus-visible:text-fg"
          >
            {more} more
          </button>
        )}
      </div>
    </Property>
  );
}
