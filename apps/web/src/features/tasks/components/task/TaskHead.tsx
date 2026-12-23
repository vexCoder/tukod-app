import {
  EditPanel,
  Icon,
  MoreMenu,
  Segmented,
  TextField,
  TitleInput,
} from '@tukod/ui';
import {Archive, CircleX} from 'lucide-react';
import {useEffect, useState} from 'react';
import {useUpdateTask} from '../../api/tasks';
import {lockedBy} from '../../hooks/read-only';
import {useTaskActions} from '../../hooks/use-task-actions';
import {messageOf, type Task, type TaskType} from '@/lib/api';
import {useTaskEditor} from '@/stores/task-editor';
import {TASK_TYPES} from '../../utils/board/filters';
import {InPlace} from './parts';

const TYPE_OPTIONS = TASK_TYPES.map(type => ({value: type, label: type}));

/**
 * The task at the top of its page: its key and type, title, goal and scope,
 * edited in place, and its menu: Edit task, Cancel task…, Archive… and
 * Delete task…; once cancelled, Restore task in place of the first two; once
 * archived, only Delete task….
 */
export function TaskHead({task}: {task: Task}) {
  // Edit task, from its card's or its row's menu.
  const asked = useTaskEditor(s => s.taskId === task.id);
  const answered = useTaskEditor(s => s.done);
  const [editing, setEditing] = useState(asked);
  useEffect(() => {
    if (!asked) return;
    setEditing(true);
    answered();
  }, [asked, answered]);
  const actions = useTaskActions(
    task,
    lockedBy(task) === null ? {onEdit: () => setEditing(true)} : {},
  );
  return (
    <header className="flex flex-col gap-10">
      <div className="flex items-center gap-8 font-mono text-small">
        <span className="text-faint select-text">{task.key}</span>
        <span className="text-accent-ink">{task.type}</span>
        {(task.archivedAt !== null || task.cancelledAt !== null) && (
          <span className="flex items-center gap-4 font-sans text-caption text-faint">
            <Icon
              icon={task.archivedAt !== null ? Archive : CircleX}
              size={12}
            />
            {task.archivedAt !== null ? 'Archived' : 'Cancelled'}
          </span>
        )}
      </div>
      <InPlace state={editing ? 'editing' : 'reading'} className="gap-10">
        {editing ? (
          <TaskEditor task={task} onDone={() => setEditing(false)} />
        ) : (
          <>
            <div className="flex items-center gap-10">
              <h1 className="min-w-0 flex-1 text-display font-semibold text-fg select-text">
                {task.title}
              </h1>
              {actions.items.length > 0 && (
                <MoreMenu
                  label={`${task.key}'s actions`}
                  actions={actions.items}
                />
              )}
            </div>
            {task.goal && (
              <dl className="flex flex-col gap-4">
                <dt className="text-caption text-faint">Goal</dt>
                <dd className="text-body text-fg select-text">{task.goal}</dd>
              </dl>
            )}
            {task.scope && (
              <dl className="flex flex-col gap-4">
                <dt className="text-caption text-faint">Scope</dt>
                <dd className="text-body whitespace-pre-wrap text-muted select-text">
                  {task.scope}
                </dd>
              </dl>
            )}
          </>
        )}
      </InPlace>
      {actions.dialogs}
    </header>
  );
}

/** The task's title, type, goal and scope, opened to edit. */
function TaskEditor({task, onDone}: {task: Task; onDone: () => void}) {
  const update = useUpdateTask(task);
  const [title, setTitle] = useState(task.title);
  const [type, setType] = useState<TaskType>(task.type);
  const [goal, setGoal] = useState(task.goal);
  const [scope, setScope] = useState(task.scope);
  const [refusal, setRefusal] = useState<string | null>(null);
  return (
    <EditPanel
      label="Edit the task"
      hint="Its agents read the change on their next turn"
      confirmDisabled={title.trim() === ''}
      onConfirm={() =>
        update
          .mutateAsync({
            id: task.id,
            title,
            type,
            goal: goal.trim(),
            scope: scope.trim(),
          })
          .then(onDone, (error: unknown) => setRefusal(messageOf(error)))
      }
      onCancel={onDone}
      error={refusal}
    >
      <TitleInput
        label="Title"
        value={title}
        onValueChange={setTitle}
        autoFocus
      />
      <Segmented
        label="Type"
        hideLabel
        mono
        options={TYPE_OPTIONS}
        value={type}
        onValueChange={setType}
      />
      <TextField
        label="Goal"
        value={goal}
        onValueChange={setGoal}
        placeholder="What is true once it’s done"
      />
      <TextField
        label="Scope"
        value={scope}
        onValueChange={setScope}
        placeholder="What’s in it, and what isn’t"
        multiline
      />
    </EditPanel>
  );
}
