// What the person can do with a task that stopped, on its card and on its
// page: keep going or stop here; or, once it is done but its folder still
// holds something, approve it anyway, which asks first.
import {ConfirmDialog} from '@tukod/ui';
import {type ReactNode, useState} from 'react';
import {type BoardTask, messageOf} from '@/lib/api';
import {useStopped as useStoppedApi} from '../api/board';

export interface StoppedTask {
  /** What stopped, like `It stopped`. */
  title: string;
  /** What happened, in words. */
  message: string;
  goLabel: string;
  go: () => unknown;
  /** Lets it be. `null` when there is nothing to let go of. */
  stop: (() => unknown) | null;
}

/** `stopped` is `null` while nothing about the task stopped. */
export function useStoppedTask(task: BoardTask): {
  stopped: StoppedTask | null;
  /** Why it couldn't go on, if it couldn't. */
  error: string | null;
  /** Render it once, beside the buttons. */
  dialog: ReactNode;
} {
  const {keepGoing, stopHere, approveAnyway} = useStoppedApi(task);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const which = {taskId: task.id};
  const run = async (action: () => Promise<unknown>) => {
    setError(null);
    try {
      const refusal = await action();
      if (typeof refusal === 'string') setError(refusal);
    } catch (e) {
      setError(messageOf(e));
    }
  };
  const {attention} = task;
  const message = attention?.message ?? '';
  let stopped: StoppedTask | null = null;
  if (attention?.kind === 'would_lose') {
    stopped = {
      title: 'Not approved yet',
      message,
      goLabel: 'Approve anyway',
      go: () => setAsking(true),
      stop: null,
    };
  } else if (
    task.stopped &&
    (attention === null || attention.kind === 'stopped')
  ) {
    stopped = {
      title: 'It stopped',
      message: message || 'Its work stopped part-way.',
      goLabel: 'Keep going',
      go: () => run(() => keepGoing.mutateAsync(which)),
      stop: () => run(() => stopHere.mutateAsync(which)),
    };
  }
  return {
    stopped,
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
        onConfirm={() =>
          run(() => approveAnyway.mutateAsync(which)).then(() =>
            setAsking(false),
          )
        }
        keeps="Its branches stay."
      >
        {message}
      </ConfirmDialog>
    ),
  };
}
