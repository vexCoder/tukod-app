import {createContext, type ReactNode, useContext} from 'react';
import {cn} from '../../utils/cn';

/** Whether what is drawn is in a Thread, whose line goes through its icons. */
const InThread = createContext(false);

/** Whether what draws this is a row of a Thread. */
export const useInThread = () => useContext(InThread);

/** What happened to a task, one thing under another, all joined by one line. */
export function Thread({children}: {children: ReactNode}) {
  return (
    <InThread.Provider value>
      <div className="flex flex-col">{children}</div>
    </InThread.Provider>
  );
}

export interface ThreadRowProps {
  /** What a reader further down knows it by. */
  id: string;
  /** A line with its icon, or a card with its avatar. */
  kind: 'line' | 'card';
  children: ReactNode;
}

/**
 * One thing in a Thread. The line comes down to its icon from the row above
 * and goes on to the next, whatever each is; the first has none above it and
 * the last none below.
 */
export function ThreadRow({id, kind, children}: ThreadRowProps) {
  const card = kind === 'card';
  return (
    <div
      data-row={id}
      className={cn('group/row relative', card ? 'pt-4 pb-12' : 'pb-8')}
    >
      <span
        aria-hidden
        data-rail="above"
        className={cn(
          'absolute top-0 left-13 w-1 bg-guide group-first/row:hidden',
          card ? 'h-22' : 'h-11',
        )}
      />
      <span
        aria-hidden
        data-rail="below"
        className={cn(
          'absolute bottom-0 left-13 w-1 bg-guide group-last/row:hidden',
          card ? 'top-22' : 'top-11',
        )}
      />
      {children}
    </div>
  );
}
