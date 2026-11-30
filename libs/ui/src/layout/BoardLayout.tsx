import type {ReactNode} from 'react';
import {NoticeLines, type ScreenNotice} from './notice';

export interface BoardLayoutProps {
  /** Across the top, the page's full width, like a cancelled task's banner. */
  banner?: ReactNode;
  /** What the screen couldn't do, over the columns, like work items that didn't start. */
  notice?: ScreenNotice;
  /** The board's columns. They scroll sideways with the page. */
  children: ReactNode;
}

/**
 * A board's page: its columns filling the page, under any notice
 * (design/tukod.figcraft, Screens › Board).
 */
export function BoardLayout({banner, notice, children}: BoardLayoutProps) {
  return (
    <div className="flex min-h-full flex-col">
      {banner}
      <NoticeLines notice={notice} className="px-14 pt-12" />
      <div className="flex flex-1 flex-col px-14 pt-12 pb-14">{children}</div>
    </div>
  );
}
