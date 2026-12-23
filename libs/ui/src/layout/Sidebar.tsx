import type {ReactNode} from 'react';

export interface SidebarProps {
  /** The project's name, at its head. */
  title: string;
  /** At the end of its head, like search and new task. */
  actions?: ReactNode;
  /** Its pages and sections. */
  children: ReactNode;
}

/** The open project's sidebar: its name and branch, then its pages. */
export function Sidebar({title, actions, children}: SidebarProps) {
  return (
    <nav
      aria-label={`${title} pages`}
      className="flex w-sidebar shrink-0 flex-col gap-1 overflow-x-hidden overflow-y-auto border-r border-line pb-12"
    >
      <div className="flex h-bar shrink-0 items-center gap-8 pr-16 pl-20">
        <span className="min-w-0 flex-1 truncate text-heading font-semibold text-fg">
          {title}
        </span>
        {actions}
      </div>
      {/* 12 to the first page, with the column's two 1 gaps; a section
          brings its own. */}
      <div className="h-10 shrink-0 has-[+_[data-sidebar-section]]:h-0" />
      {children}
    </nav>
  );
}
