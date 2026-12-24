import {
  ArchivedBanner,
  CancelledBanner,
  CleaningBanner,
  DURATION,
  EASE_IN,
  EASE_OUT,
} from '@tukod/ui';
import {AnimatePresence, motion} from 'motion/react';
import {useNow} from '@/hooks/use-now';
import type {Task} from '@/lib/api';
import {spanOf} from '@/utils/age';
import {useTaskActions} from '../hooks/use-task-actions';
import {lockedBy} from '../hooks/read-only';

/**
 * Across the top of a task's pages while they can only be read: cancelled,
 * how long ago, what was kept, and Restore or Delete task…; archived, how
 * long ago and Delete task…; or being archived or deleted. As it comes it
 * slides down; as it goes it folds up (base). Nothing while the task is
 * open.
 */
export function TaskBanner({
  task,
  className,
}: {
  task: Task;
  /** Its sides, like `px-48`, to match the page under it. */
  className: string;
}) {
  const actions = useTaskActions(task);
  const now = useNow();
  const locked = lockedBy(task);
  return (
    <>
      <AnimatePresence initial={false}>
        {locked !== null && (
          <motion.div
            key={locked}
            initial={{height: 0}}
            animate={{
              height: 'auto',
              transition: {duration: DURATION.base, ease: EASE_OUT},
            }}
            exit={{
              height: 0,
              transition: {duration: DURATION.base, ease: EASE_IN},
            }}
            className="shrink-0 overflow-hidden"
          >
            {locked === 'archived' ? (
              <ArchivedBanner
                ago={spanOf(task.archivedAt ?? now, now)}
                onDelete={() => actions.ask('delete')}
                className={className}
              />
            ) : locked === 'cleaning' ? (
              <CleaningBanner
                doing={
                  task.cleaning?.kind === 'delete' ? 'Deleting' : 'Archiving'
                }
                className={className}
              />
            ) : (
              <CancelledBanner
                ago={spanOf(task.cancelledAt ?? now, now)}
                onRestore={actions.restore}
                onDelete={() => actions.ask('delete')}
                className={className}
              />
            )}
          </motion.div>
        )}
      </AnimatePresence>
      {actions.dialogs}
    </>
  );
}
