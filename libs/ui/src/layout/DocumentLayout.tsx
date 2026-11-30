import type {ReactNode} from 'react';
import {NoticeLines, type ScreenNotice} from './notice';

export interface DocumentLayoutProps {
  /** Across the top, the page's full width, like a cancelled task's banner. */
  banner?: ReactNode;
  /** What the screen couldn't do, over its head. */
  notice?: ScreenNotice;
  /** Its head: the meta line, the title and the labelled text. */
  head?: ReactNode;
  /** Its sections, top to bottom. */
  children?: ReactNode;
}

/**
 * A page read top to bottom, like a task's plan or the Overview: its head,
 * then its sections, filling the page's width (design/tukod.figcraft,
 * Screens › Task plan).
 */
export function DocumentLayout({
  banner,
  notice,
  head,
  children,
}: DocumentLayoutProps) {
  return (
    <div className="@container flex flex-col">
      {banner}
      {/* Below 720 wide its sides drop to 24, so nothing scrolls sideways. */}
      <div className="flex min-w-0 flex-col gap-32 px-24 pt-28 pb-40 @min-[720px]:px-48">
        <NoticeLines notice={notice} />
        {head}
        {children}
      </div>
    </div>
  );
}
