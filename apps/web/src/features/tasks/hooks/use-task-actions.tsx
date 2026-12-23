// What can be done to a task from its menu: editing it, cancelling it,
// restoring it once cancelled, and removing it, with the dialogs that ask
// first (design/tukod.figcraft, Components — Task actions; handover §1,
// Dialog). It is approved by moving it to a done column.
import {useNavigate, useParams} from '@tanstack/react-router';
import {ConfirmDialog, type MenuAction, TextAction} from '@tukod/ui';
import {CircleX, Pencil, RotateCcw, Trash2} from 'lucide-react';
import {type ReactNode, useState} from 'react';
import {messageOf, type Task} from '@/lib/api';
import {TASKS_PAGES, tasksPageOf, usePlaces} from '@/stores/places';
import {useCancelTask, useRemoveTask, useRestoreTask} from '../api/tasks';

export interface TaskActions {
  /** The menu's entries: an open task's, a cancelled one's, or an approved one's. */
  items: MenuAction[];
  /** The dialogs its entries open; render them once, beside the menu. */
  dialogs: ReactNode;
  /** Restores a cancelled task at once: it loses nothing. */
  restore: () => void;
  /** Asks first, then removes the task. */
  askRemove: () => void;
}

/**
 * A task's actions. Restoring happens at once; cancelling and removing ask
 * first. A task removed while one of its pages shows goes back to its
 * project's board, or its list if that was used last; anywhere else, the
 * page stays.
 */
export function useTaskActions(
  task: Task,
  {onEdit}: {onEdit?: () => void} = {},
): TaskActions {
  const cancel = useCancelTask(task);
  const restore = useRestoreTask(task);
  const remove = useRemoveTask(task);
  const navigate = useNavigate();
  const shown = useParams({strict: false}) as {taskId?: string};
  const [asking, setAsking] = useState<'cancel' | 'remove' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cancelled = task.cancelledAt !== null;
  const approved = task.approvedAt !== null;

  const ask = (which: 'cancel' | 'remove') => {
    setError(null);
    setAsking(which);
  };
  const close = (open: boolean) => {
    if (!open) setAsking(null);
  };
  const run = async (action: () => Promise<unknown>) => {
    setError(null);
    try {
      await action();
      setAsking(null);
    } catch (e) {
      setError(messageOf(e));
    }
  };
  const restoreIt = () => restore.mutate({id: task.id});
  const removeItem: MenuAction = {
    label: 'Remove task…',
    icon: Trash2,
    danger: true,
    onSelect: () => ask('remove'),
  };
  const items: MenuAction[] = cancelled
    ? [
        {label: 'Restore task', icon: RotateCcw, onSelect: restoreIt},
        removeItem,
      ]
    : approved
      ? [removeItem]
      : [
          ...(onEdit
            ? [{label: 'Edit task', icon: Pencil, onSelect: onEdit}]
            : []),
          {
            label: 'Cancel task…',
            icon: CircleX,
            onSelect: () => ask('cancel'),
          },
          removeItem,
        ];

  const refusal = error && (
    <span role="alert" className="mt-8 block text-small text-failed">
      {error}
    </span>
  );
  const dialogs = (
    <>
      <ConfirmDialog
        open={asking === 'cancel'}
        onOpenChange={close}
        title={`Cancel ${task.key}?`}
        aside={
          <span className="text-small text-faint">
            Nothing on its branch is lost.
          </span>
        }
        cancelLabel="Keep it"
        confirmLabel="Cancel task"
        confirmKind="primary"
        onConfirm={() => run(() => cancel.mutateAsync({id: task.id}))}
        keeps="The task is kept, with its folder, and you can restore it."
      >
        Its agents stop their turns.
        {refusal}
      </ConfirmDialog>
      <ConfirmDialog
        open={asking === 'remove'}
        onOpenChange={close}
        title={`Remove ${task.key}?`}
        aside={
          cancelled || approved ? undefined : (
            <TextAction
              kind="link"
              icon={CircleX}
              onClick={() => ask('cancel')}
            >
              Cancel it instead
            </TextAction>
          )
        }
        cancelLabel="Keep it"
        confirmLabel="Remove task"
        confirmKind="danger"
        onConfirm={() =>
          run(async () => {
            await remove.mutateAsync({id: task.id});
            if (shown.taskId === task.id) {
              await navigate({
                to: TASKS_PAGES[
                  tasksPageOf(usePlaces.getState(), task.projectId)
                ],
                params: {projectId: task.projectId},
              });
            }
          })
        }
        keeps="Its branches stay."
      >
        Its folder goes, with every change in it, and so do its questions,
        milestones, goals and work items.
        {refusal}
      </ConfirmDialog>
    </>
  );

  return {items, dialogs, restore: restoreIt, askRemove: () => ask('remove')};
}
