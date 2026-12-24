import {
  ConfirmDialog,
  EditPanel,
  IconButton,
  TaggedText,
  TextField,
  TitleInput,
} from '@tukod/ui';
import {Pencil, Trash2} from 'lucide-react';
import {useState} from 'react';
import {messageOf, type Task, type WorkItem} from '@/lib/api';
import {useAsked} from '@/stores/asks';
import {useRemoveWorkItem, useUpdateWorkItem} from '../../api/plan';
import {useReadOnly} from '../../hooks/read-only';

export interface WorkItemHeadProps {
  task: Task;
  item: WorkItem;
  /** Runs once it is removed, to leave its page. */
  onRemoved: () => unknown;
}

/** Its key, title and description, edited in place; and removing it. */
export function WorkItemHead({task, item, onRemoved}: WorkItemHeadProps) {
  const update = useUpdateWorkItem(task);
  const remove = useRemoveWorkItem(task);
  const readOnly = useReadOnly();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(item.title);
  const [description, setDescription] = useState(item.description);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const key = `${task.key}-W${item.number}`;

  function edit(): void {
    setTitle(item.title);
    setDescription(item.description);
    setError(null);
    setEditing(true);
  }

  useAsked('edit-item', task.id, () => {
    if (!readOnly) edit();
  });

  async function save(): Promise<void> {
    setError(null);
    try {
      await update.mutateAsync({
        taskId: task.id,
        number: item.number,
        title,
        description: description.trim(),
      });
      setEditing(false);
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <header className="flex flex-col gap-10">
      <p className="font-mono text-small text-faint select-text">{key}</p>
      {editing ? (
        <EditPanel
          label={`Edit W${item.number}`}
          hint="Its agents read the new description on their next turn"
          onConfirm={save}
          onCancel={() => setEditing(false)}
          confirmDisabled={title.trim() === ''}
        >
          <TitleInput
            label="Title"
            value={title}
            onValueChange={setTitle}
            placeholder="What it is"
          />
          <TextField
            label="Description"
            value={description}
            onValueChange={setDescription}
            placeholder="What it does, and how it’s done"
            multiline
            tags
            autoFocus
          />
        </EditPanel>
      ) : (
        <>
          <div className="flex items-center gap-10">
            <h1 className="text-display font-semibold text-fg select-text transition-opacity duration-180 starting:opacity-0">
              {item.title}
            </h1>
            {!readOnly && (
              <IconButton icon={Pencil} label="Edit" size={14} onClick={edit} />
            )}
            <span className="flex-1" />
            {!readOnly && (
              <IconButton
                icon={Trash2}
                label={`Remove W${item.number}`}
                size={14}
                onClick={() => setRemoving(true)}
              />
            )}
          </div>
          {item.description && (
            <p className="whitespace-pre-wrap text-body text-fg-soft select-text transition-opacity duration-180 starting:opacity-0">
              <TaggedText text={item.description} />
            </p>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="text-small text-failed">
          {error}
        </p>
      )}
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title={`Remove ${key}?`}
        cancelLabel="Keep it"
        confirmLabel="Remove work item"
        onConfirm={async () => {
          try {
            await remove.mutateAsync({taskId: task.id, number: item.number});
            setRemoving(false);
            await onRemoved();
          } catch (e) {
            setRemoving(false);
            setError(messageOf(e));
          }
        }}
      >
        Its test cases go with it. What it changed in the task’s folder stays.
        This can’t be undone.
      </ConfirmDialog>
    </header>
  );
}
