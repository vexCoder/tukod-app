// A task in its done column whose folder still holds something no branch has:
// it isn't approved until the person says to anyway, which asks first.
import {ConfirmDialog} from '@tukod/ui';
import {type ReactNode, useState} from 'react';
import {type BoardTask, messageOf} from '@/lib/api';
import {useApproveAnyway} from '../api/board';

export function useWouldLose(task: BoardTask): {
  /** What would be lost, in words. `null` while nothing holds it back. */
  loses: string | null;
  /** Asks, then approves it anyway. */
  approve: () => void;
  /** Why it couldn't be approved, if it couldn't. */
  error: string | null;
  /** Render it once, beside the button. */
  dialog: ReactNode;
} {
  const approveAnyway = useApproveAnyway(task);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const {attention} = task;
  const loses = attention?.kind === 'would_lose' ? attention.message : null;
  return {
    loses,
    approve: () => setAsking(true),
    error,
    dialog: (
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={`Approve ${task.key} anyway?`}
        aside={
          <span className="text-small text-faint">It can’t be undone.</span>
        }
        cancelLabel="Keep it"
        confirmLabel="Approve anyway"
        onConfirm={async () => {
          setError(null);
          try {
            await approveAnyway.mutateAsync({taskId: task.id});
          } catch (e) {
            setError(messageOf(e));
          }
          setAsking(false);
        }}
        keeps="Its branches stay."
      >
        {loses}
      </ConfirmDialog>
    ),
  };
}
