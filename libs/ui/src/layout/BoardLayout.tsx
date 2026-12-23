import {type ReactNode, useRef} from 'react';
import {NoticeLines, type ScreenNotice} from './notice';
import {useSidewaysScroll} from './use-sideways-scroll';

export interface BoardLayoutProps {
  /** Across the top, the page's full width, like a cancelled task's banner. */
  banner?: ReactNode;
  /** What the screen couldn't do, over the columns, like work items that didn't start. */
  notice?: ScreenNotice;
  /** Floating at the page's bottom centre, 28 up, like a refused move's toast. */
  toast?: ReactNode;
  /** The board's columns. They scroll under the notice, sideways and down. */
  children: ReactNode;
}

/**
 * A board's page: its columns filling the page, under any notice
 * (design/tukod.figcraft, Screens › Board). They scroll sideways with the
 * wheel while none is taller than the page, and by dragging an empty part;
 * the scrollbar shows whenever a column is cut off.
 */
export function BoardLayout({
  banner,
  notice,
  toast,
  children,
}: BoardLayoutProps) {
  const area = useRef<HTMLDivElement>(null);
  useSidewaysScroll(area);
  return (
    <div className="relative flex h-full flex-col">
      {banner}
      <NoticeLines notice={notice} className="px-14 pt-12" />
      <div
        ref={area}
        className="scrollbar-x-shown min-h-0 flex-1 overflow-auto data-pulling:cursor-grabbing data-pulling:select-none"
      >
        {/* As wide as its columns, so that the last one ends 14 off too. */}
        <div className="flex min-h-full w-max min-w-full flex-col px-14 pt-12 pb-14">
          {children}
        </div>
      </div>
      {toast && (
        <div className="absolute bottom-28 left-1/2 z-10 w-max max-w-[90%] -translate-x-1/2">
          {toast}
        </div>
      )}
    </div>
  );
}
