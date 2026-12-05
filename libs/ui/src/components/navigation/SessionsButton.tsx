import {Button} from '@ui-sdk/react/button';
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from '@ui-sdk/react/popover';
import {OctagonX, Play, Square} from 'lucide-react';
import {type ReactNode, useState} from 'react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';

/** One agent's conversation that's running a turn or waiting on you. */
export interface SessionRow {
  id: string;
  /** Its project's key, like `TUK`. */
  projectKey: string;
  /** What it is: `TUK-12 · Build · W2` for a work item's agent, `linkhq · Chat` for a chat. */
  name: string;
  status: 'working' | 'waiting';
}

export interface SessionsButtonProps {
  /** Every project's running sessions, newest first, each keeping its place. */
  sessions: readonly SessionRow[];
  /** A row was clicked: open that session. The list closes. */
  onOpen: (id: string) => unknown;
  /** Its Stop: stops that session's turn and drops its queue. */
  onStop: (id: string) => unknown;
  /** Stop all: every session in every project, with no confirm. */
  onStopAll: () => unknown;
  /**
   * What the cell shows, in a 16×16 slot: an icon or a 16px image. The
   * filled play without one.
   */
  glyph?: ReactNode;
  className?: string;
}

const CELL =
  'relative inline-flex h-bar w-window-cell shrink-0 cursor-default items-center justify-center text-fg outline-none transition-colors duration-120 hover:bg-hover data-open:bg-hover focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-accent-ink';

/** How the button names itself: its count, and how many wait on you. */
function labelOf(sessions: readonly SessionRow[]): string {
  if (sessions.length === 0) return 'Sessions';
  const waiting = sessions.filter(s => s.status === 'waiting').length;
  return `Sessions, ${sessions.length} running${waiting > 0 ? `, ${waiting} waiting on you` : ''}`;
}

/**
 * The window bar's sessions cell: a glyph with a badge counting the running
 * sessions of every project, orange when one waits on you. It drops the
 * list of them, each with its Stop, and Stop all.
 */
export function SessionsButton({
  sessions,
  onOpen,
  onStop,
  onStopAll,
  glyph,
  className,
}: SessionsButtonProps) {
  const [cell, setCell] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  // Stop all fades every dot out together, until the rows leave.
  const [stopping, setStopping] = useState(false);
  const waiting = sessions.some(s => s.status === 'waiting');
  const count = sessions.length;

  return (
    <Popover
      open={open}
      onOpenChange={next => {
        setOpen(next);
        if (!next) setStopping(false);
      }}
    >
      <PopoverTrigger
        ref={setCell}
        aria-label={labelOf(sessions)}
        className={cn(CELL, className)}
      >
        <span
          data-slot="glyph"
          className="flex size-16 items-center justify-center overflow-hidden [&>img]:size-16"
        >
          {glyph ?? <Icon icon={Play} size={16} className="fill-current" />}
        </span>
        {count > 0 && (
          <span
            // Turning orange it pulses once; the count changes at once.
            key={waiting ? 'waiting' : 'working'}
            aria-hidden
            data-slot="badge"
            data-tone={waiting ? 'waiting' : 'working'}
            className={cn(
              'absolute top-9 left-25 flex h-14 min-w-14 items-center justify-center rounded-full px-3 font-mono text-[10px] leading-none font-semibold text-on-accent',
              waiting ? 'animate-pulse-once bg-needs-you' : 'bg-working',
            )}
          >
            {count}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent
        anchor={cell}
        side="bottom"
        align="end"
        sideOffset={4}
        className="flex w-400 flex-col border border-edge bg-raised shadow-menu outline-none origin-(--transform-origin) transition-[opacity,scale] duration-180 ease-out data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0 data-ending-style:duration-120 data-ending-style:ease-in"
      >
        <div className="flex shrink-0 items-center gap-6 px-12 pt-10 pb-6 text-caption text-faint">
          <PopoverTitle className="font-normal">Running sessions</PopoverTitle>
          <span data-slot="count">{count}</span>
          <span className="flex-1" />
          <span>every project</span>
        </div>
        {count === 0 ? (
          <div className="flex flex-col items-center gap-6 px-12 pt-18 pb-20 text-center">
            <Icon icon={Play} size={16} className="fill-current text-faint" />
            <p className="text-body text-fg-soft">Nothing running</p>
            <p className="w-260 text-small leading-[1.45] text-faint">
              Sessions show here while an agent works or waits on you, in any
              project.
            </p>
          </div>
        ) : (
          <>
            <ul
              aria-label="Running sessions"
              className="flex max-h-320 flex-col overflow-y-auto px-4 pb-4"
            >
              {sessions.map(session => (
                <Row
                  key={session.id}
                  session={session}
                  stopping={stopping}
                  onOpen={() => {
                    setOpen(false);
                    void onOpen(session.id);
                  }}
                  onStop={() => onStop(session.id)}
                />
              ))}
            </ul>
            <Button
              onClick={() => {
                setStopping(true);
                return onStopAll();
              }}
              className="flex h-38 shrink-0 cursor-default items-center gap-8 border-t border-edge px-12 text-left outline-none transition-colors duration-120 hover:bg-hover focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-accent-ink"
            >
              <Icon icon={OctagonX} size={14} className="text-muted" />
              <span className="text-body text-fg-soft">Stop all</span>
              <span className="flex-1" />
              <span className="text-small text-faint">
                {`${count} ${count === 1 ? 'session' : 'sessions'}, and what's queued`}
              </span>
            </Button>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}

interface RowProps {
  session: SessionRow;
  stopping: boolean;
  onOpen: () => void;
  onStop: () => unknown;
}

/** A running session: its project, what it is, its state, and its Stop. */
function Row({session, stopping, onOpen, onStop}: RowProps) {
  const waiting = session.status === 'waiting';
  return (
    <li
      data-status={session.status}
      className="flex h-36 shrink-0 items-center gap-10 pr-4 pl-8 transition-colors duration-120 hover:bg-hover"
    >
      <Button
        onClick={onOpen}
        aria-label={`${session.name}, ${waiting ? 'waiting on you' : 'working'}`}
        className="flex h-full min-w-0 flex-1 cursor-default items-center gap-10 text-left outline-none focus-visible:outline-1 focus-visible:outline-accent-ink"
      >
        <span className="w-30 shrink-0 truncate font-mono text-small text-faint">
          {session.projectKey}
        </span>
        <span
          title={session.name}
          className="min-w-0 flex-1 truncate text-body text-fg"
        >
          {session.name}
        </span>
        <span className="flex w-104 shrink-0 items-center gap-6 text-small">
          <span
            data-slot="dot"
            className={cn(
              'size-6 shrink-0 rounded-full transition-opacity duration-260',
              waiting ? 'bg-needs-you' : 'animate-breathe bg-working',
              stopping && 'opacity-0',
            )}
          />
          <span className={waiting ? 'text-needs-you' : 'text-faint'}>
            {waiting ? 'waiting on you' : 'working'}
          </span>
        </span>
      </Button>
      <Button
        onClick={onStop}
        aria-label={`Stop ${session.name}`}
        className="flex size-control-sm shrink-0 cursor-default items-center justify-center text-muted outline-none transition-colors duration-120 hover:bg-control hover:text-fg focus-visible:outline-1 focus-visible:outline-accent-ink"
      >
        <Icon icon={Square} size={12} />
      </Button>
    </li>
  );
}

export interface CellDotProps {
  /** reply: the chat's agent replied since you last looked. waiting: it waits on you. */
  dot: 'reply' | 'waiting' | null;
  /** The window bar cell it marks, like the Chat toggle. */
  children: ReactNode;
}

/** A window bar cell with a dot like a new message's: 8 round, at x 28, y 14. */
export function CellDot({dot, children}: CellDotProps) {
  return (
    <span className="relative inline-flex">
      {children}
      {dot !== null && (
        <span
          role="img"
          aria-label={dot === 'waiting' ? 'Waiting on you' : 'New reply'}
          data-tone={dot}
          className={cn(
            'pointer-events-none absolute top-14 left-28 size-8 rounded-full transition-opacity duration-180 starting:opacity-0',
            dot === 'waiting' ? 'animate-pulse-once bg-needs-you' : 'bg-fg',
          )}
        />
      )}
    </span>
  );
}
