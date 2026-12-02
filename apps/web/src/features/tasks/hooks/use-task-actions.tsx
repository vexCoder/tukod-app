// What can be done to a task from its menu: editing it, approving it,
// cancelling it, restoring it once cancelled, and removing it, with the
// dialogs that ask first (design/tukod.figcraft, Components — Task actions;
// handover §1, Dialog).
import {useNavigate, useParams} from '@tanstack/react-router';
import {ConfirmDialog, type MenuAction, TextAction} from '@tukod/ui';
import {BadgeCheck, CircleX, Pencil, RotateCcw, Trash2} from 'lucide-react';
import {type ReactNode, useState} from 'react';
import {type ApproveResult, messageOf, type Task} from '@/lib/api';
import {
  useApproveTask,
  useCancelTask,
  useRemoveTask,
  useRestoreTask,
} from '../api/tasks';
import {leftoverGroups} from '../utils/list/leftovers';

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

/** What approving found would be lost, shown before Approve anyway. */
function Leftovers({leftovers}: {leftovers: ApproveResult['leftovers']}) {
  return (
    // Inside the dialog's description, a paragraph: spans laid out as blocks.
    <span role="list" className="mt-12 flex flex-col gap-10">
      {leftoverGroups(leftovers).map(group => (
        <span
          key={group.key}
          role="listitem"
          aria-label={group.title}
          className="flex flex-col gap-4"
        >
          <span className="text-body text-fg-soft">{group.title}</span>
          {group.files.map(file => (
            <span
              key={file}
              className="truncate pl-12 font-mono text-small text-faint"
            >
              {file}
            </span>
          ))}
        </span>
      ))}
    </span>
  );
}

/**
 * A task's actions. Restoring happens at once; cancelling and removing ask
 * first. Approving approves at once when nothing would be lost; otherwise
 * it lists what would be and asks before approving anyway. A task removed
 * while one of its pages shows goes back to its project's Tasks; anywhere
 * else, the page stays.
 */
export function useTaskActions(
  task: Task,
  {onEdit}: {onEdit?: () => void} = {},
): TaskActions {
  const cancel = useCancelTask(task);
  const restore = useRestoreTask(task);
  const remove = useRemoveTask(task);
  const approve = useApproveTask(task);
  const navigate = useNavigate();
  const shown = useParams({strict: false}) as {taskId?: string};
  const [asking, setAsking] = useState<'cancel' | 'remove' | 'approve' | null>(
    null,
  );
  const [leftovers, setLeftovers] = useState<ApproveResult['leftovers'] | null>(
    null,
  );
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
  /** Approves it; what would be lost, or why it couldn't, asks first. */
  const approveIt = async (anyway: boolean) => {
    setError(null);
    try {
      const result = await approve.mutateAsync({
        id: task.id,
        ...(anyway && {anyway: true}),
      });
      if (result.approved) {
        setAsking(null);
        return;
      }
      setLeftovers(result.leftovers);
    } catch (e) {
      setError(messageOf(e));
    }
    setAsking('approve');
  };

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
            label: 'Approve…',
            icon: BadgeCheck,
            onSelect: () => {
              setLeftovers(null);
              void approveIt(false);
            },
          },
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
        open={asking === 'approve'}
        onOpenChange={close}
        title={`Approve ${task.key}?`}
        aside={
          <span className="text-small text-faint">It can’t be undone.</span>
        }
        cancelLabel="Keep it"
        confirmLabel={leftovers ? 'Approve anyway' : 'Approve'}
        confirmKind={leftovers ? 'danger' : 'primary'}
        onConfirm={() => approveIt(leftovers !== null)}
        keeps="Its branches stay."
      >
        {leftovers ? (
          <>
            Approving deletes its folders, and this would go with them:
            <Leftovers leftovers={leftovers} />
          </>
        ) : (
          'Approving deletes its folders.'
        )}
        {refusal}
      </ConfirmDialog>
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
        keeps="The task is kept, with its folders, and you can restore it from Cancelled."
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
                to: '/projects/$projectId/tasks',
                params: {projectId: task.projectId},
              });
            }
          })
        }
        keeps="Its branches stay."
      >
        Its folders go, with every change in them, and so do its board,
        questions, milestones, goals and work items.
        {refusal}
      </ConfirmDialog>
    </>
  );

  return {items, dialogs, restore: restoreIt, askRemove: () => ask('remove')};
}
