import type {ReactNode} from 'react';
import {NoticeLines, noticeLines, type ScreenNotice} from './notice';

export interface CanvasLayoutProps {
  /** What the canvas is, read out. */
  label: string;
  /** The canvas, filling the page beside the side panel. */
  children: ReactNode;
  /** Floating at the top left, like the canvas's actions. */
  topLeft?: ReactNode;
  /** At the bottom left, a faint hint of what to do. A notice takes its place. */
  hint?: ReactNode;
  /** What the screen couldn't do, in the hint's place. */
  notice?: ScreenNotice;
  /** Floating at the bottom right, like the zoom bar. */
  bottomRight?: ReactNode;
  /** Beside the canvas behind a divider, like the inspector of what's picked. */
  side?: ReactNode;
}

/**
 * A page that is one canvas, like the workflow editor: the canvas with its
 * floating controls in the corners, and a panel beside it while there is one
 * (design/tukod.figcraft, Screens › Workflow editor).
 */
export function CanvasLayout({
  label,
  children,
  topLeft,
  hint,
  notice,
  bottomRight,
  side,
}: CanvasLayoutProps) {
  const noticed = noticeLines(notice).length > 0;
  return (
    <div className="flex h-full min-h-0">
      <section aria-label={label} className="relative min-w-0 flex-1">
        {children}
        {topLeft && (
          <div className="absolute top-16 left-16 z-10">{topLeft}</div>
        )}
        {(noticed || hint) && (
          <div className="absolute bottom-24 left-20 z-10">
            {noticed ? <NoticeLines notice={notice} /> : hint}
          </div>
        )}
        {bottomRight && (
          <div className="absolute right-16 bottom-16 z-10">{bottomRight}</div>
        )}
      </section>
      {side && (
        <div className="flex w-340 shrink-0 flex-col overflow-y-auto border-l border-line p-20 transition duration-180 starting:opacity-0 motion-safe:starting:translate-x-4">
          {side}
        </div>
      )}
    </div>
  );
}
