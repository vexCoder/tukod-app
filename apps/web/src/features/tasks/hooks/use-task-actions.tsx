// What can be done to a task from its menu: editing it, cancelling it,
// restoring it once cancelled, and removing it, with the two dialogs that
// ask first (design/tukod.figcraft, Components — Task actions).
import {useNavigate, useParams} from '@tanstack/react-router';
import {ConfirmDialog, type MenuAction, TextAction} from '@tukod/ui';
import {CircleX, Pencil, RotateCcw, Trash2} from 'lucide-react';
import {type ReactNode, useState} from 'react';
import {messageOf, type Task} from '@/lib/api';
import {useCancelTask, useRemoveTask, useRestoreTask} from '../api/tasks';

export interface TaskActions {
  /** The menu's entries: an open task's, or a cancelled one's. */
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
 * project's Tasks; anywhere else, the page stays.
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

  const items: MenuAction[] = cancelled
    ? [
        {label: 'Restore task', icon: RotateCcw, onSelect: restoreIt},
        {
          label: 'Remove task…',
          icon: Trash2,
          danger: true,
          onSelect: () => ask('remove'),
        },
      ]
    : [
        ...(onEdit
          ? [{label: 'Edit task', icon: Pencil, onSelect: onEdit}]
          : []),
        {label: 'Cancel task…', icon: CircleX, onSelect: () => ask('cancel')},
        {
          label: 'Remove task…',
          icon: Trash2,
          danger: true,
          onSelect: () => ask('remove'),
        },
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
      >
        Its agents stop their turns. The task is kept, with its worktree, and
        you can restore it from Cancelled.
        {refusal}
      </ConfirmDialog>
      <ConfirmDialog
        open={asking === 'remove'}
        onOpenChange={close}
        title={`Remove ${task.key}?`}
        aside={
          cancelled ? undefined : (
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
                to: '/projects/$projectId/tasks',
                params: {projectId: task.projectId},
              });
            }
          })
        }
      >
        Its worktree goes, with every change in it, and so do its board,
        questions, milestones, goals and work items. Its branches stay.
        {refusal}
      </ConfirmDialog>
    </>
  );

  return {items, dialogs, restore: restoreIt, askRemove: () => ask('remove')};
}
