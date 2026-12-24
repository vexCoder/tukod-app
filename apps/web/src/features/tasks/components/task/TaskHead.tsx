import {MoreMenu, TaggedText} from '@tukod/ui';
import type {Task} from '@/lib/api';
import {useUpdateTask} from '../../api/tasks';
import {useTaskActions} from '../../hooks/use-task-actions';
import {EditInPlace} from '../EditInPlace';

/**
 * The task at the top of its page: its title and overview, each edited in
 * place, and its menu: Cancel task…, Archive… and Delete task…; once
 * cancelled, Restore task in place of the first; once archived, only Delete
 * task….
 */
export function TaskHead({task}: {task: Task}) {
  const update = useUpdateTask(task);
  const actions = useTaskActions(task);
  return (
    <header className="flex flex-col gap-10">
      <div className="flex items-start gap-10">
        <div className="min-w-0 flex-1">
          <EditInPlace
            label="Title"
            kind="title"
            value={task.title}
            required="A task needs a title."
            onSave={title => update.mutateAsync({id: task.id, title})}
          >
            <h1 className="text-display font-semibold text-fg select-text">
              {task.title}
            </h1>
          </EditInPlace>
        </div>
        {actions.items.length > 0 && (
          <MoreMenu label={`${task.key}'s actions`} actions={actions.items} />
        )}
      </div>
      <EditInPlace
        label="Overview"
        kind="lines"
        value={task.overview}
        placeholder="What it’s for, why, and the main idea of how"
        onSave={overview => update.mutateAsync({id: task.id, overview})}
      >
        <p className="text-body leading-22 whitespace-pre-wrap text-fg-soft select-text">
          <TaggedText text={task.overview} />
        </p>
      </EditInPlace>
      {actions.dialogs}
    </header>
  );
}
