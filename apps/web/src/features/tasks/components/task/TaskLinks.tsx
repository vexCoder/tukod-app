import {Link} from '@tanstack/react-router';
import {TaskChip} from '@tukod/ui';
import {useState} from 'react';
import type {Task, TaskLinks as Links} from '@/lib/api';
import {useBoard} from '../../api/board';
import {useTaskLinks} from '../../api/tasks';
import {asTag} from '../../utils/task/links';

/** How many related tasks show before the rest are asked for. */
const SHOWN = 5;

type Linked = Links['needs'][number] & {why?: string};

/** The tasks this one needs done first, those that wait for it, and those it has to do with. */
export function TaskLinks({task}: {task: Pick<Task, 'id' | 'projectId'>}) {
  const {data: links} = useTaskLinks(task.id);
  const {data: board} = useBoard(task.projectId);
  const [all, setAll] = useState(false);
  const columns = board?.columns ?? [];
  if (!links) return null;
  const {needs, waitedBy, related} = links;
  const more = all ? 0 : related.length - SHOWN;
  const chips = (tasks: readonly Linked[]) =>
    tasks.map(({why, ...linked}) => {
      const column = columns.find(c => c.id === linked.columnId);
      return (
        <TaskChip
          key={linked.id}
          task={asTag(linked, columns)}
          note={[column?.name, why].filter(Boolean).join(' · ')}
          render={
            <Link
              to="/projects/$projectId/tasks/$taskId"
              params={{projectId: task.projectId, taskId: linked.id}}
            />
          }
        />
      );
    });
  const groups = [
    {label: 'Needed first', tasks: needs},
    {label: 'Waits for this', tasks: waitedBy},
    {label: 'Related', tasks: all ? related : related.slice(0, SHOWN)},
  ].filter(({tasks}) => tasks.length > 0);
  if (groups.length === 0) return null;
  return (
    <dl
      aria-label="Linked tasks"
      className="flex flex-wrap items-center gap-x-12 gap-y-6 text-small text-muted"
    >
      {groups.map(({label, tasks}) => (
        <div key={label} className="flex flex-wrap items-center gap-8">
          <dt>{label}</dt>
          <dd className="flex flex-wrap items-center gap-6">
            {chips(tasks)}
            {label === 'Related' && more > 0 && (
              <button
                type="button"
                onClick={() => setAll(true)}
                className="cursor-default text-faint outline-none hover:text-muted focus-visible:text-fg"
              >
                {more} more
              </button>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
