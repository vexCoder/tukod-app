import {AnimatePresence, motion} from 'motion/react';
import type {ReactNode} from 'react';
import {cn} from '../utils/cn';
import {DURATION, EASE_IN, EASE_OUT} from '../utils/motion';

/** The docked chat's width, as `w-dock` has it. */
const DOCK = 360;

export interface AppShellProps {
  /** The project rail, full height on the left. */
  rail: ReactNode;
  /** The open project's sidebar, full height beside the rail. */
  sidebar?: ReactNode;
  /** The window bar, over the page and the chat. */
  bar: ReactNode;
  /** The page. */
  children: ReactNode;
  /** The chat, docked on the right while it is open. */
  chat?: ReactNode;
  className?: string;
}

/** The app's frame: the rail, the sidebar, the window bar, the page, and the docked chat. */
export function AppShell({
  rail,
  sidebar,
  bar,
  children,
  chat,
  className,
}: AppShellProps) {
  return (
    <div
      className={cn(
        'flex h-screen overflow-hidden bg-app font-sans text-body text-fg',
        className,
      )}
    >
      {rail}
      {sidebar}
      <div className="flex min-w-0 flex-1 flex-col">
        {bar}
        <div className="flex min-h-0 flex-1">
          <main className="min-w-0 flex-1 overflow-auto">{children}</main>
          {/* It slides in from the right, the page making room, and out a step quicker. */}
          <AnimatePresence initial={false}>
            {chat && (
              <motion.aside
                key="chat"
                aria-label="Chat"
                initial={{width: 0}}
                animate={{
                  width: DOCK,
                  transition: {duration: DURATION.slow, ease: EASE_OUT},
                }}
                exit={{
                  width: 0,
                  transition: {duration: DURATION.base, ease: EASE_IN},
                }}
                className="flex shrink-0 justify-end overflow-hidden border-l border-line"
              >
                <div className="flex w-dock shrink-0 flex-col">{chat}</div>
              </motion.aside>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
