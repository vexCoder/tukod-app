// Approving a task is moving it to a done column: its folder goes, so the
// person is asked first, wherever the move starts.
import {ConfirmDialog} from '@tukod/ui';
import {type ReactNode, useState} from 'react';
import {type MoveOutcome, messageOf, type Task} from '@/lib/api';
import {useMoveTask} from '../api/board';
import {refusalWords} from '../utils/board/board';

export interface Approval {
  /** Asks, then moves the task to this done column. */
  ask: (
    task: Pick<Task, 'id' | 'key'>,
    column: {id: string; name: string},
  ) => void;
  /** Render it once, beside what asks. */
  dialog: ReactNode;
}

/**
 * Asks before a task is approved. A move the workflow refuses, or one that
 * fails, says why in the dialog; `onRefused` hears of the refusal too.
 */
export function useApproval(
  projectId: string,
  onRefused?: (taskId: string, outcome: MoveOutcome) => void,
): Approval {
  const move = useMoveTask(projectId);
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState<{
    task: Pick<Task, 'id' | 'key'>;
    column: {id: string; name: string};
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function approve(): Promise<void> {
    if (!asked) return;
    setError(null);
    try {
      const outcome = await move.mutateAsync({
        taskId: asked.task.id,
        to: asked.column.id,
      });
      if (!outcome.moved && outcome.refusal !== null) {
        setError(
          refusalWords(asked.task.key, asked.column.name, outcome.refusal).line,
        );
        onRefused?.(asked.task.id, outcome);
        return;
      }
      setOpen(false);
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return {
    ask: (task, column) => {
      setError(null);
      setAsked({task, column});
      setOpen(true);
    },
    dialog: (
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Approve ${asked?.task.key ?? ''}?`}
        cancelLabel="Not yet"
        confirmLabel="Approve"
        confirmKind="primary"
        onConfirm={approve}
        keeps="Its branches stay. If its folder still holds something no branch has, tukod tells you before it goes."
      >
        {`It moves to ${asked?.column.name ?? 'Done'} and its folder is deleted.`}
        {error && (
          <span role="alert" className="mt-8 block text-small text-failed">
            {error}
          </span>
        )}
      </ConfirmDialog>
    ),
  };
}
