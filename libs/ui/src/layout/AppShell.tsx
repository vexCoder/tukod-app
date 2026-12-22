import {AnimatePresence, motion} from 'motion/react';
import {type PointerEvent, type ReactNode, useRef, useState} from 'react';
import {cn} from '../utils/cn';
import {DURATION, EASE_IN, EASE_OUT} from '../utils/motion';

/** The docked chat's widths (design/tukod.figcraft, Navigation › Dock edge). */
export const DOCK = {default: 360, min: 320, max: 640} as const;

/** The page always keeps at least this much beside the chat. */
const PAGE_MIN = 480;

/** The dock's left border, its divider: the chat lays out inside it. */
const DIVIDER = 1;

export interface AppShellProps {
  /** The project rail, full height on the left; nothing before there is any project. */
  rail: ReactNode;
  /** The open project's sidebar, full height beside the rail. */
  sidebar?: ReactNode;
  /** The window bar, over the page and the chat. */
  bar: ReactNode;
  /** The page. */
  children: ReactNode;
  /** The chat, docked on the right while it is open. */
  chat?: ReactNode;
  /** How wide the chat is; 360 unless it was resized. */
  chatWidth?: number;
  /** Its left edge was dragged, or double-clicked back to 360. */
  onChatWidthChange?: (width: number) => void;
  className?: string;
}

/** The app's frame: the rail, the sidebar, the window bar, the page, and the docked chat. */
export function AppShell({
  rail,
  sidebar,
  bar,
  children,
  chat,
  chatWidth = DOCK.default,
  onChatWidthChange,
  className,
}: AppShellProps) {
  const area = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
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
        <div ref={area} className="flex min-h-0 flex-1">
          <main className="min-w-0 flex-1 overflow-auto">{children}</main>
          {/* It slides in from the right, the page making room, and out a step quicker. */}
          <AnimatePresence initial={false}>
            {chat && (
              <motion.aside
                key="chat"
                aria-label="Chat"
                initial={{width: 0}}
                animate={{
                  width: chatWidth,
                  // Dragged, it follows the pointer at once.
                  transition: dragging
                    ? {duration: 0}
                    : {duration: DURATION.slow, ease: EASE_OUT},
                }}
                exit={{
                  width: 0,
                  transition: {duration: DURATION.base, ease: EASE_IN},
                }}
                className="relative flex shrink-0 border-l border-line"
              >
                {/* Its edge sits over the divider, outside what clips. */}
                {onChatWidthChange && (
                  <DockEdge
                    width={chatWidth}
                    room={() => area.current?.clientWidth ?? Infinity}
                    onDragging={setDragging}
                    onWidthChange={onChatWidthChange}
                  />
                )}
                {/* Inside the divider, the chat keeps its whole width and
                    moves with the dock's edge as it slides, never squeezed:
                    what isn't in yet is past the window's right. */}
                <div className="flex min-w-0 flex-1 justify-start overflow-hidden">
                  <div
                    className="flex shrink-0 flex-col overflow-hidden"
                    style={{width: chatWidth - DIVIDER}}
                  >
                    {chat}
                  </div>
                </div>
              </motion.aside>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

/** A width the chat may take, beside a page that keeps its 480. */
function clamp(width: number, room: number): number {
  const most = Math.max(DOCK.min, Math.min(DOCK.max, room - PAGE_MIN));
  return Math.round(Math.min(most, Math.max(DOCK.min, width)));
}

/**
 * The chat's left edge, which resizes it: 8 wide on the divider. Hovered a
 * moment, a 2px line shows; dragged, an accent line and the width beside the
 * pointer. Double-clicked, it goes back to 360.
 */
function DockEdge({
  width,
  room,
  onDragging,
  onWidthChange,
}: {
  width: number;
  /** How wide the page and the chat are together. */
  room: () => number;
  onDragging: (dragging: boolean) => void;
  onWidthChange: (width: number) => void;
}) {
  const start = useRef<{x: number; width: number} | null>(null);
  const [drag, setDrag] = useState<{y: number} | null>(null);

  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    // It keeps the drag when the pointer leaves the thin edge.
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // A pointer the browser doesn't know can't be captured.
    }
    start.current = {x: event.clientX, width};
    setDrag({
      y: event.clientY - event.currentTarget.getBoundingClientRect().top,
    });
    onDragging(true);
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (!start.current) return;
    setDrag({
      y: event.clientY - event.currentTarget.getBoundingClientRect().top,
    });
    onWidthChange(
      clamp(start.current.width + start.current.x - event.clientX, room()),
    );
  };
  const up = () => {
    if (!start.current) return;
    start.current = null;
    setDrag(null);
    onDragging(false);
  };

  return (
    <div
      role="separator"
      aria-label="Chat width"
      aria-orientation="vertical"
      aria-valuenow={width}
      aria-valuemin={DOCK.min}
      aria-valuemax={DOCK.max}
      data-dragging={drag ? '' : undefined}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onDoubleClick={() => onWidthChange(DOCK.default)}
      className="group absolute inset-y-0 -left-5 z-10 w-8 cursor-col-resize touch-none"
    >
      {/* The line: on hover after a moment, in the accent while dragged. */}
      <span
        aria-hidden
        className="absolute inset-y-0 left-3 w-2 bg-gray-12 opacity-0 transition-opacity duration-120 group-hover:opacity-100 group-hover:delay-150 group-data-dragging:bg-accent group-data-dragging:opacity-100 group-data-dragging:delay-0"
      />
      {drag && (
        <span
          data-width
          className="pointer-events-none absolute left-10 border border-edge bg-raised px-6 py-2 font-mono text-caption text-fg-soft"
          style={{top: drag.y - 10}}
        >
          {width}
        </span>
      )}
    </div>
  );
}
