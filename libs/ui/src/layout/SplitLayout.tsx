import type {ReactNode} from 'react';
import {NoticeLines, type ScreenNotice} from './notice';

export interface SplitLayoutProps {
  /** Across the top, over both columns, like a cancelled task's banner. */
  banner?: ReactNode;
  /** What the main column shows, read out, like a work item's id and title. */
  label: string;
  /** What the screen couldn't do, at the top of the main column. */
  notice?: ScreenNotice;
  /** The main column, top to bottom. It scrolls with the page. */
  children: ReactNode;
  /** Beside it, like a work item's properties; it stays in view as the page scrolls,
   * and scrolls on its own when it is taller than the window. */
  side: ReactNode;
}

/**
 * A page of one thing beside its properties, like a work item: the main
 * column, and the panel staying in view beside it, with no divider
 * (design/tukod.figcraft, Screens › Work item).
 */
export function SplitLayout({
  banner,
  label,
  notice,
  children,
  side,
}: SplitLayoutProps) {
  return (
    <div className="flex min-h-full flex-col">
      {banner}
      <div className="flex flex-1">
        <article
          aria-label={label}
          className="flex min-w-0 flex-1 flex-col gap-28 px-56 pt-28 pb-40"
        >
          <NoticeLines notice={notice} />
          {children}
        </article>
        {/* As tall as the page's room at most, then it scrolls on its own. */}
        <div className="sticky top-0 flex max-h-[calc(100dvh-var(--spacing-bar))] w-320 shrink-0 flex-col self-start overflow-y-auto px-20 py-24">
          {side}
        </div>
      </div>
    </div>
  );
}
