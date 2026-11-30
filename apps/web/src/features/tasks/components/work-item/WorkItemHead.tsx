import {
  ConfirmDialog,
  EditPanel,
  IconButton,
  TextField,
  TitleInput,
} from '@tukod/ui';
import {Pencil, Trash2} from 'lucide-react';
import {useState} from 'react';
import {type BoardWorkItem, messageOf, type Task} from '@/lib/api';
import {useRemoveWorkItem, useUpdateWorkItem} from '../../api/work-items';
import {useReadOnly} from '../../hooks/read-only';
import {AGENT} from '../../utils/board/board';

export interface WorkItemHeadProps {
  task: Task;
  item: BoardWorkItem;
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
      <p className="font-mono text-small text-faint">{key}</p>
      {editing ? (
        <EditPanel
          label={`Edit W${item.number}`}
          hint={`${AGENT} reads the new description on its next turn`}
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
            autoFocus
          />
        </EditPanel>
      ) : (
        <>
          <div className="flex items-center gap-10">
            <h1 className="text-display font-semibold text-fg transition-opacity duration-180 starting:opacity-0">
              {item.title}
            </h1>
            {!readOnly && (
              <>
                <IconButton
                  icon={Pencil}
                  label="Edit"
                  size={14}
                  onClick={edit}
                />
                <span className="flex-1" />
                <IconButton
                  icon={Trash2}
                  label={`Remove W${item.number}`}
                  size={14}
                  onClick={() => setRemoving(true)}
                />
              </>
            )}
          </div>
          {item.description && (
            <p className="whitespace-pre-wrap text-body text-fg-soft transition-opacity duration-180 starting:opacity-0">
              {item.description}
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
        Its test cases and its sessions go with it. This can’t be undone.
      </ConfirmDialog>
    </header>
  );
}
