import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from '@ui-sdk/react/collapsible';
import {
  ArrowRight,
  Brain,
  ChevronRight,
  CircleHelp,
  LoaderCircle,
  type LucideIcon,
  Square,
  SquareCheck,
} from 'lucide-react';
import {createContext, type ReactNode, useContext, useState} from 'react';
import ThoughtLine from '../../bits/ThoughtLine';
import {cn} from '../../utils/cn';
import {TextAction} from '../actions/TextAction';
import {Icon} from '../base/Icon';
import {detailOf, usePart} from './Part';
import {useInThread} from './Thread';

/** Whether an event sits in a run of them, so it joins the next with the rail. */
const InActivity = createContext(false);

/** Whether an event is in an open fold of tool calls: closer, with no rail. */
const InFold = createContext(false);

/** Whether what draws this is in an open fold of tool calls. */
export const useInFold = () => useContext(InFold);

/** The events in an open fold, one under another beside a thin line. */
export function Folded({children}: {children: ReactNode}) {
  return (
    <InActivity.Provider value={false}>
      <InFold.Provider value>
        <div className="ml-9 flex flex-col gap-2 border-l border-guide pl-16">
          {children}
        </div>
      </InFold.Provider>
    </InActivity.Provider>
  );
}

/**
 * Events between messages, stacked 4 apart and joined by a thin rail: from
 * the first icon's centre to the last's. A lone event has none.
 */
export function Activity({children}: {children: ReactNode}) {
  return (
    <InActivity.Provider value>
      <div className="flex flex-col gap-4">{children}</div>
    </InActivity.Provider>
  );
}

/**
 * The rail from an event's icon down to the next one's: its own height on
 * from its icon's centre (11), and the gap. Not after the last.
 */
function RailDown() {
  return useContext(InActivity) ? (
    <span
      aria-hidden
      data-rail
      className="absolute top-11 left-13 h-[calc(100%+4px)] w-1 bg-guide group-last/event:hidden"
    />
  ) : null;
}

export interface ChatEventProps {
  icon: LucideIcon;
  /** What the icon says, where nothing else does, like `failed`. */
  label?: string;
  /** The icon's colour, like `text-failed`; faint by default. */
  tone?: string;
  /** What happened, in one line. */
  children: ReactNode;
  /** What can be done about it, before its time. */
  action?: ReactNode;
  time?: string;
  /** More of it, under the line, opened from it: output, steps, a form. */
  detail?: ReactNode;
  /** Its detail starts open. */
  defaultOpen?: boolean;
  className?: string;
}

const LINE =
  'flex min-h-22 items-center transition-opacity duration-180 starting:opacity-0';
const MARK =
  'relative flex h-18 w-26 shrink-0 items-center justify-center bg-app';

/**
 * One event on the rail: an icon, a line saying what happened, and its time.
 * Its detail is open while its Part is held, then as the person left it.
 */
export function ChatEvent({
  icon,
  label,
  tone = 'text-faint',
  children,
  action,
  time,
  detail,
  defaultOpen = false,
  className,
}: ChatEventProps) {
  const [open, setOpen] = useState(defaultOpen);
  const inFold = useInFold();
  const {id, held} = usePart();
  const inThread = useInThread();
  const row = cn(
    LINE,
    inFold ? 'gap-8' : 'gap-10',
    // Its time stands under the ones in the cards.
    inThread && !inFold && 'pr-13',
  );
  const mark = (
    <span className={inFold ? 'flex w-12 shrink-0' : MARK}>
      <Icon icon={icon} label={label} size={12} className={tone} />
    </span>
  );
  const when = time && (
    <time className="shrink-0 text-caption text-faint">{time}</time>
  );
  if (detail === undefined) {
    return (
      <div className={cn('group/event relative', row, className)}>
        <RailDown />
        {mark}
        <span
          data-part={id}
          className="flex min-w-0 flex-1 items-center gap-6 text-small select-text"
        >
          {children}
        </span>
        {action}
        {when}
      </div>
    );
  }
  return (
    <Collapsible
      open={open || held}
      onOpenChange={setOpen}
      className={cn('group/event relative', className)}
    >
      <RailDown />
      <div className={row}>
        {mark}
        <CollapsibleTrigger
          data-part={id}
          className="group flex min-w-0 flex-1 cursor-default items-center gap-6 text-left text-small outline-none focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent-ink"
        >
          {children}
          <Icon
            icon={ChevronRight}
            size={12}
            className="shrink-0 text-faint transition-transform duration-120 group-data-open:rotate-90"
          />
        </CollapsibleTrigger>
        {action}
        {when}
      </div>
      <CollapsiblePanel className="h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-180 ease-out data-ending-style:h-0 data-ending-style:duration-120 data-ending-style:ease-in data-starting-style:h-0">
        <div
          data-part={id && detailOf(id)}
          className={cn('select-text', inFold ? 'py-4' : 'pt-4 pb-6 pl-36')}
        >
          {detail}
        </div>
      </CollapsiblePanel>
    </Collapsible>
  );
}

/** A verb in an event, like `Read` or `Ran`. */
export function Verb({children}: {children: ReactNode}) {
  return <span className="shrink-0 text-muted">{children}</span>;
}

/** A path, a key or a search in an event, in mono. */
export function Mono({children}: {children: ReactNode}) {
  return (
    <span className="truncate font-mono text-small text-fg-soft">
      {children}
    </span>
  );
}

/** A command in an event, in mono on a dark chip. */
export function Command({children}: {children: ReactNode}) {
  return (
    <span className="truncate bg-sheet px-6 font-mono text-small text-fg-soft">
      {children}
    </span>
  );
}

/** How long it took, like `3.1s`. */
export function Took({children}: {children: ReactNode}) {
  return (
    <span className="shrink-0 font-mono text-caption text-faint">
      {children}
    </span>
  );
}

export interface OutputLine {
  text: string;
  tone?: 'failed' | 'done' | 'muted';
}

const OUTPUT_TONE = {
  failed: 'text-failed',
  done: 'text-done',
  muted: 'text-muted',
} as const;

/** What a command printed, under its event. */
export function Output({lines}: {lines: readonly OutputLine[]}) {
  return (
    <pre className="flex flex-col gap-2 overflow-x-auto bg-sheet px-10 py-8 font-mono text-small text-fg-soft">
      {lines.map((line, at) => (
        <span
          key={`${at}:${line.text}`}
          className={line.tone ? OUTPUT_TONE[line.tone] : undefined}
        >
          {line.text}
        </span>
      ))}
    </pre>
  );
}

export interface PlanStep {
  text: string;
  state: 'done' | 'doing' | 'todo';
}

/** The agent's plan: each step, done, being done, or still to do. */
export function PlanSteps({steps}: {steps: readonly PlanStep[]}) {
  return (
    <ol className="flex flex-col gap-4">
      {steps.map(step => (
        <li
          key={step.text}
          data-state={step.state}
          className={cn(
            'flex items-center gap-8 text-small',
            step.state === 'done'
              ? 'text-faint'
              : step.state === 'doing'
                ? 'text-fg'
                : 'text-muted',
          )}
        >
          <Icon
            icon={
              step.state === 'done'
                ? SquareCheck
                : step.state === 'doing'
                  ? LoaderCircle
                  : Square
            }
            size={12}
            className={
              step.state === 'doing' ? 'animate-spin text-working' : undefined
            }
          />
          {step.text}
        </li>
      ))}
    </ol>
  );
}

export interface ThinkingProps {
  /** How long so far, like `4s`. */
  took?: string;
  /** What it is thinking, as it streams. */
  thought?: string;
}

/** The agent thinking now: “Thinking…” shimmers, its thought streaming under it. */
export function Thinking({took, thought}: ThinkingProps) {
  const {id} = usePart();
  return (
    <div className="flex flex-col">
      <div className={cn(LINE, 'gap-10')}>
        <span className={MARK}>
          <Icon icon={Brain} size={12} className="animate-breathe text-muted" />
        </span>
        <ThoughtLine working took={took} />
      </div>
      {thought && (
        <p
          data-part={id}
          className="pt-4 pb-6 pl-36 text-small text-faint italic select-text"
        >
          {thought}
        </p>
      )}
    </div>
  );
}

export interface ThoughtProps {
  /** How long it took, like `4s`, when that is known. */
  took?: string;
  children: string;
}

/** What the agent thought, once it did: how long it took, opening to it. */
export function Thought({took, children}: ThoughtProps) {
  return (
    <ChatEvent
      icon={Brain}
      detail={<p className="text-small text-faint italic">{children}</p>}
    >
      <ThoughtLine working={false} took={took} />
    </ChatEvent>
  );
}

export interface PermissionPromptProps {
  /** What it asks to run. */
  command: string;
  onAllow: () => unknown;
  onReject: () => unknown;
}

/** A question from the agent before it runs something: the command, Reject and Allow. */
export function PermissionPrompt({
  command,
  onAllow,
  onReject,
}: PermissionPromptProps) {
  const {id} = usePart();
  const box = (
    <div className="flex min-w-0 flex-1 flex-col gap-10 bg-raised px-12 py-10">
      <code
        data-part={id}
        className="bg-sheet px-8 py-6 font-mono text-small text-fg select-text"
      >
        {command}
      </code>
      <div className="flex items-center justify-end gap-14">
        <button
          type="button"
          onClick={() => void onReject()}
          className="cursor-default text-small text-muted outline-none hover:text-fg-soft focus-visible:text-fg"
        >
          Reject
        </button>
        <TextAction onClick={onAllow}>Allow</TextAction>
      </div>
    </div>
  );
  if (!useInThread()) return box;
  return (
    <div className="flex gap-10">
      <span className={cn(MARK, 'mt-9')}>
        <Icon icon={CircleHelp} size={12} className="text-needs-you" />
      </span>
      {box}
    </div>
  );
}

/** A move from one column to another, in an event. */
export function Moved({from, to}: {from: string; to: string}) {
  return (
    <>
      <span className="shrink-0 text-fg-soft">{from}</span>
      <Icon icon={ArrowRight} size={12} className="shrink-0 text-faint" />
      <span className="shrink-0 text-fg-soft">{to}</span>
    </>
  );
}
