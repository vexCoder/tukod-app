import {
  EditPanel,
  Icon,
  MoreMenu,
  ScopeFields,
  TaggedText,
  type ScopePlace,
  Segmented,
  TextField,
  TitleInput,
} from '@tukod/ui';
import {Archive, CircleX} from 'lucide-react';
import {useEffect, useState} from 'react';
import {useUpdateTask} from '../../api/tasks';
import {lockedBy} from '../../hooks/read-only';
import {useTaskActions} from '../../hooks/use-task-actions';
import {type BoardTask, messageOf, type Task, type TaskType} from '@/lib/api';
import {useTaskEditor} from '@/stores/task-editor';
import {TASK_TYPES} from '../../utils/board/filters';
import {InPlace} from './parts';
import {TaskLinks} from './TaskLinks';
import {TaskPicker} from './TaskPicker';

const TYPE_OPTIONS = TASK_TYPES.map(type => ({value: type, label: type}));

/**
 * The task at the top of its page: its key and type, title and overview,
 * edited in place with its scope, and its menu: Edit task, Cancel task…, Archive… and
 * Delete task…; once cancelled, Restore task in place of the first two; once
 * archived, only Delete task….
 */
export function TaskHead({
  task,
  onBoard,
}: {
  task: Task;
  onBoard: Pick<BoardTask, 'needs'>;
}) {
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
          <TaskEditor
            task={task}
            onBoard={onBoard}
            onDone={() => setEditing(false)}
          />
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
            {task.overview && (
              <p className="text-body leading-22 whitespace-pre-wrap text-fg-soft select-text">
                <TaggedText text={task.overview} />
              </p>
            )}
            <TaskLinks task={task} />
          </>
        )}
      </InPlace>
      {actions.dialogs}
    </header>
  );
}

/** The task's title, type, overview, scope and what it needs first, opened to edit. */
function TaskEditor({
  task,
  onBoard,
  onDone,
}: {
  task: Task;
  onBoard: Pick<BoardTask, 'needs'>;
  onDone: () => void;
}) {
  const update = useUpdateTask(task);
  const [title, setTitle] = useState(task.title);
  const [type, setType] = useState<TaskType>(task.type);
  const [overview, setOverview] = useState(task.overview);
  const [scope, setScope] = useState<ScopePlace[]>(task.scope);
  const [leftOut, setLeftOut] = useState(task.leftOut);
  const [needs, setNeeds] = useState(onBoard.needs);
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
            overview: overview.trim(),
            scope,
            leftOut: leftOut.trim(),
            needs,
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
        label="Overview"
        value={overview}
        onValueChange={setOverview}
        placeholder="What it’s for, why, and the main idea of how"
        multiline
        tags
      />
      <ScopeFields places={scope} onPlacesChange={setScope} />
      <TextField
        label="Left out"
        value={leftOut}
        onValueChange={setLeftOut}
        placeholder="What it doesn’t do"
      />
      <TaskPicker task={task} value={needs} onValueChange={setNeeds} />
    </EditPanel>
  );
}
