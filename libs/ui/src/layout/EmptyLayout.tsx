import type {ReactNode} from 'react';
import {NoticeLines, type ScreenNotice} from './notice';

export interface EmptyLayoutProps {
  /** What the screen couldn't do, over its empty state. */
  notice?: ScreenNotice;
  /** Its EmptyState, which centres itself across. */
  children: ReactNode;
}

/**
 * A page with nothing on it yet, or whose thing is gone: its empty state, at
 * the page's padding (design/tukod.figcraft, Screens › No tasks).
 */
export function EmptyLayout({notice, children}: EmptyLayoutProps) {
  return (
    <div className="flex flex-col gap-12 px-48 pt-28 pb-40">
      <NoticeLines notice={notice} />
      {children}
    </div>
  );
}
