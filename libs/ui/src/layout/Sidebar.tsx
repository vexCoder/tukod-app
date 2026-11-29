import type {ReactNode} from 'react';

export interface SidebarProps {
  /** The project's name, at its head. */
  title: string;
  /** The branch its tasks start from, faint and mono beside the name. */
  branch?: string;
  /** At the end of its head, like search and new task. */
  actions?: ReactNode;
  /** Its pages and sections. */
  children: ReactNode;
}

/** The open project's sidebar: its name and branch, then its pages. */
export function Sidebar({title, branch, actions, children}: SidebarProps) {
  return (
    <nav
      aria-label={`${title} pages`}
      className="flex w-sidebar shrink-0 flex-col gap-1 overflow-y-auto border-r border-line px-10 pb-10"
    >
      <div className="flex h-bar shrink-0 items-center gap-8 pr-4 pl-8">
        <span className="truncate text-heading font-semibold text-fg">
          {title}
        </span>
        {branch && (
          <span className="font-mono text-small text-faint">{branch}</span>
        )}
        <span className="flex-1" />
        {actions}
      </div>
      <div className="h-6 shrink-0" />
      {children}
    </nav>
  );
}
