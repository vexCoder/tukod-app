import {type ReactNode, useLayoutEffect, useRef} from 'react';
import {NoticeLines, type ScreenNotice} from '../../layout/notice';
import {cn} from '../../utils/cn';
import {DiffTotals, Updating} from './DiffMarks';

export interface ChangesLayoutProps {
  /** Across the top, over both sides, like a cancelled task's banner. */
  banner?: ReactNode;
  /** Down the left: the ChangesList. */
  list: ReactNode;
  /** What the right side shows, read out, like `W1 Google OAuth client`. */
  label: string;
  /**
   * Which one the right side shows. When it changes, the right side starts
   * at its top; while it stays, the right side keeps its scroll as what it
   * shows changes.
   */
  view: string;
  /** What the screen couldn't do, over the right side. */
  notice?: ScreenNotice;
  /** The right side: its head, then its files, or its empty state. */
  children: ReactNode;
}

/**
 * A task's Changes page: its list down the left, 320 wide (280 on a
 * narrow page), and the picked one's changes on the right, each side
 * scrolling on its own. Nothing scrolls sideways but a hunk's long lines.
 */
export function ChangesLayout({
  banner,
  list,
  label,
  view,
  notice,
  children,
}: ChangesLayoutProps) {
  const right = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // A new pick starts at its top.
    right.current?.scrollTo({top: 0});
  }, [view]);
  return (
    <div className="@container flex h-full min-h-0 flex-col">
      {banner}
      <div className="flex min-h-0 flex-1">
        <div className="w-320 shrink-0 overflow-y-auto border-r border-line py-8 @max-[880px]:w-280">
          {list}
        </div>
        <div
          ref={right}
          role="region"
          aria-label={label}
          data-view={view}
          className="min-w-0 flex-1 overflow-x-hidden overflow-y-auto"
        >
          <NoticeLines notice={notice} className="px-16 pt-12" />
          {children}
        </div>
      </div>
    </div>
  );
}

export interface ChangesFilesProps {
  children: ReactNode;
  className?: string;
}

/** The files, one block right under another, edge to edge, with a line over the first. */
export function ChangesFiles({children, className}: ChangesFilesProps) {
  return (
    <div className={cn('mt-12 mb-24 border-t border-line', className)}>
      {children}
    </div>
  );
}

export interface ChangesSectionProps {
  files: number;
  added: number;
  removed: number;
  /** While its agents work, what they are doing, like `updating as Build works`. */
  live?: string;
  /** At its head's end, like See in Changes. */
  action?: ReactNode;
  /** Its files, as DiffFiles. */
  children: ReactNode;
}

/**
 * A work item page's Changes: its head with the totals, and the same file
 * blocks as the Changes page, edge to edge within the section.
 */
export function ChangesSection({
  files,
  added,
  removed,
  live,
  action,
  children,
}: ChangesSectionProps) {
  return (
    <section aria-label="Changes" className="flex flex-col gap-10">
      <div className="flex flex-wrap items-center gap-8">
        <h3 className="text-body font-semibold text-fg-soft">Changes</h3>
        <DiffTotals files={files} added={added} removed={removed} />
        {live && <Updating size="caption">{live}</Updating>}
        <span className="flex-1" />
        {action}
      </div>
      <ChangesFiles className="my-0">{children}</ChangesFiles>
    </section>
  );
}
