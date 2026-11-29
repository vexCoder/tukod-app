import type {ReactNode} from 'react';

export interface RailProps {
  /** The projects, then Add project. */
  children: ReactNode;
  /** At the bottom, like Workflows and Settings. */
  footer?: ReactNode;
}

/** The project rail: every project as a round badge, the app's own places at the bottom. */
export function Rail({children, footer}: RailProps) {
  return (
    <nav
      aria-label="Projects"
      className="flex w-rail shrink-0 flex-col items-center gap-6 overflow-y-auto border-r border-line py-6"
    >
      {children}
      <span className="flex-1" />
      {footer}
    </nav>
  );
}
