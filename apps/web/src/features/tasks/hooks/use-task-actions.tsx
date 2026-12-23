// What can be done to a task from its menu: editing it, cancelling it,
// restoring it once cancelled, archiving it and deleting it, with the
// dialogs that ask first.
import {useQueryClient} from '@tanstack/react-query';
import {useNavigate, useParams} from '@tanstack/react-router';
import {ConfirmDialog, type MenuAction, TextAction} from '@tukod/ui';
import {Archive, CircleX, Pencil, RotateCcw, Trash2} from 'lucide-react';
import {Fragment, type ReactNode, useRef, useState} from 'react';
import {messageOf, type Task, type WouldLose} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';
import {TASKS_PAGES, tasksPageOf, usePlaces} from '@/stores/places';
import {useCancelTask, useCleanTask, useRestoreTask} from '../api/tasks';
import {lossOf, workingWords} from '../utils/task/loss';

export interface TaskActions {
  /** The menu's entries: an open task's, a cancelled one's, or an archived one's. */
  items: MenuAction[];
  /** The dialogs its entries open; render them once, beside the menu. */
  dialogs: ReactNode;
  /** Restores a cancelled task at once: it loses nothing. */
  restore: () => void;
  /** Asks first, then deletes the task. */
  askDelete: () => void;
}

type Asked = 'cancel' | 'archive' | 'delete';

/** What archiving or deleting it would lose, once tukod has looked. */
type Loss = WouldLose | {failed: string} | null;

/**
 * A task's actions. Restoring happens at once; the others ask first.
 * Archiving and deleting say what would be lost, then go on by themselves:
 * the task's card says how far they are. A task deleted while one of its
 * pages shows goes back to its project's board, or its list if that was used
 * last; anywhere else, the page stays.
 */
export function useTaskActions(
  task: Task,
  {onEdit}: {onEdit?: () => void} = {},
): TaskActions {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const cancel = useCancelTask(task);
  const restore = useRestoreTask(task);
  const clean = useCleanTask(task);
  const navigate = useNavigate();
  const shown = useParams({strict: false}) as {taskId?: string};
  const [asking, setAsking] = useState<Asked | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loss, setLoss] = useState<Loss>(null);
  const looking = useRef<Promise<Loss>>(Promise.resolve(null));
  const archived = task.archivedAt !== null;

  const ask = (which: Asked) => {
    setError(null);
    setLoss(null);
    setAsking(which);
    // An archived one has no folder to lose anything from.
    if (which === 'cancel' || archived) {
      looking.current = Promise.resolve(null);
      return;
    }
    const found = queryClient
      .fetchQuery({
        ...trpc.tasks.board.wouldLose.queryOptions({taskId: task.id}),
        staleTime: 0,
      })
      .catch((e: unknown): Loss => ({failed: messageOf(e)}));
    looking.current = found;
    void found.then(what => {
      if (looking.current === found) setLoss(what);
    });
  };
  const close = (open: boolean) => {
    if (!open) setAsking(null);
  };
  const cancelIt = async () => {
    setError(null);
    try {
      await cancel.mutateAsync({id: task.id});
      setAsking(null);
    } catch (e) {
      setError(messageOf(e));
    }
  };
  const cleanIt = async (kind: 'archive' | 'delete') => {
    // Agreed to before tukod had looked: what would be lost is said first.
    if (loss === null && saysMore(await looking.current)) return;
    setAsking(null);
    // How it goes is on its card, and on its page.
    void clean.mutateAsync(kind).catch(() => {});
    if (kind === 'delete' && shown.taskId === task.id) {
      await navigate({
        to: TASKS_PAGES[tasksPageOf(usePlaces.getState(), task.projectId)],
        params: {projectId: task.projectId},
      });
    }
  };

  const restoreIt = () => restore.mutate({id: task.id});
  const archiveItem: MenuAction = {
    label: 'Archive…',
    icon: Archive,
    onSelect: () => ask('archive'),
  };
  const deleteItem: MenuAction = {
    label: 'Delete task…',
    icon: Trash2,
    danger: true,
    onSelect: () => ask('delete'),
  };
  const going = task.cleaning !== null && task.cleaning.error === null;
  const items: MenuAction[] = going
    ? []
    : archived
      ? [deleteItem]
      : task.cancelledAt !== null
        ? [
            {label: 'Restore task', icon: RotateCcw, onSelect: restoreIt},
            archiveItem,
            deleteItem,
          ]
        : [
            ...(onEdit
              ? [{label: 'Edit task', icon: Pencil, onSelect: onEdit}]
              : []),
            {
              label: 'Cancel task…',
              icon: CircleX,
              onSelect: () => ask('cancel'),
            },
            archiveItem,
            deleteItem,
          ];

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
        onConfirm={cancelIt}
        keeps="The task is kept, with its folder, and you can restore it."
      >
        Its agents stop their turns.
        {error && (
          <span role="alert" className="mt-8 block text-small text-failed">
            {error}
          </span>
        )}
      </ConfirmDialog>
      <ConfirmDialog
        open={asking === 'archive'}
        onOpenChange={close}
        title={`Archive ${task.key}?`}
        cancelLabel="Keep it"
        confirmLabel="Archive"
        confirmKind="primary"
        onConfirm={() => cleanIt('archive')}
        warning={lossWords(loss)}
        note={stopsFirst(loss)}
        keeps="Its history and branch stay. It’s in the list, under Archived."
      >
        It leaves the board, and its folder goes.
      </ConfirmDialog>
      <ConfirmDialog
        open={asking === 'delete'}
        onOpenChange={close}
        title={`Delete ${task.key}?`}
        aside={
          archived ? undefined : (
            <TextAction
              kind="link"
              icon={Archive}
              onClick={() => ask('archive')}
            >
              Archive it instead
            </TextAction>
          )
        }
        cancelLabel="Keep it"
        confirmLabel="Delete task"
        confirmKind="danger"
        onConfirm={() => cleanIt('delete')}
        warning={lossWords(loss)}
        note={stopsFirst(loss)}
        keeps="Its branch stays."
      >
        {archived
          ? 'Its whole history goes. This can’t be undone.'
          : 'Its folder and its whole history go. This can’t be undone.'}
      </ConfirmDialog>
    </>
  );

  return {items, dialogs, restore: restoreIt, askDelete: () => ask('delete')};
}

/** The dialog has more to say than it did before tukod had looked. */
function saysMore(loss: Loss): boolean {
  return lossWords(loss) !== undefined || stopsFirst(loss) !== undefined;
}

/** What would be lost, its commits in code. */
function lossWords(loss: Loss): ReactNode {
  if (loss === null) return undefined;
  if ('failed' in loss) {
    return `tukod couldn’t look for what isn’t committed: ${loss.failed}`;
  }
  return lossOf(loss)?.map(part =>
    typeof part === 'string' ? (
      <Fragment key={part}>{part}</Fragment>
    ) : (
      <code
        key={part.commit}
        className="bg-code-chip px-4 py-1 font-mono text-small text-fg"
      >
        {part.commit}
      </code>
    ),
  );
}

function stopsFirst(loss: Loss): string | undefined {
  if (loss === null || 'failed' in loss) return undefined;
  return workingWords(loss.working) ?? undefined;
}
