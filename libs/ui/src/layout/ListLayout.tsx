import {AnimatePresence, motion} from 'motion/react';
import type {ReactNode} from 'react';
import {DURATION, EASE_IN} from '../utils/motion';
import {EmptyLayout} from './EmptyLayout';
import {NoticeLines, type ScreenNotice} from './notice';

export interface ListLayoutProps {
  /** What the screen couldn't do, over the rows. */
  notice?: ScreenNotice;
  /**
   * Shown instead of the rows while there are none, like an EmptyState. It
   * fades out as the first row comes.
   */
  empty?: ReactNode;
  /** The rows and their group bands, edge to edge, each with its own insides. */
  children?: ReactNode;
}

/**
 * A list screen's page, like Tasks or Labels: its rows edge to edge, or its
 * empty state while it has none (design/tukod.figcraft, Screens › Tasks).
 */
export function ListLayout({notice, empty, children}: ListLayoutProps) {
  return (
    <AnimatePresence initial={false} mode="popLayout">
      {empty ? (
        <motion.div
          key="empty"
          exit={{
            opacity: 0,
            transition: {duration: DURATION.fast, ease: EASE_IN},
          }}
        >
          <EmptyLayout notice={notice}>{empty}</EmptyLayout>
        </motion.div>
      ) : (
        <motion.div key="rows" className="flex flex-col pt-6 pb-20">
          <NoticeLines notice={notice} className="px-20 py-8" />
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
