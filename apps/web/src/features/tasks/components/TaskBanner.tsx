import {
  ApprovedBanner,
  CancelledBanner,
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
 * Across the top of a cancelled or approved task's pages, which can only be
 * read. Cancelled: how long ago, what was kept, and Restore or Remove….
 * Approved: how long ago, and that its folders are gone. As it comes it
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
            {task.cancelledAt !== null ? (
              <CancelledBanner
                ago={spanOf(task.cancelledAt, now)}
                onRestore={actions.restore}
                onRemove={actions.askRemove}
                className={className}
              />
            ) : (
              task.approvedAt !== null && (
                <ApprovedBanner
                  ago={spanOf(task.approvedAt, now)}
                  className={className}
                />
              )
            )}
          </motion.div>
        )}
      </AnimatePresence>
      {actions.dialogs}
    </>
  );
}
