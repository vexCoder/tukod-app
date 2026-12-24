import {Button} from '@ui-sdk/react/button';
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from '@ui-sdk/react/collapsible';
import {CircleX, type LucideIcon, Square, SquareCheck} from 'lucide-react';
import {type ComponentProps, type ReactNode, useState} from 'react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';
import {MARK_COLUMN, NUMBER_COLUMN, UNDER_WORDS} from '../plan/columns';

/** How a test case went, by the backend's names. */
export type TestCaseStatus = 'passed' | 'failed' | 'untested';

const MARK: Record<
  TestCaseStatus,
  {icon: LucideIcon; tone: string; label: string}
> = {
  passed: {icon: SquareCheck, tone: 'text-done', label: 'Passed'},
  failed: {icon: CircleX, tone: 'text-failed', label: 'Failed'},
  untested: {icon: Square, tone: 'text-faint', label: 'Not tested yet'},
};

export interface WorkItemTagProps {
  /** Its number, like 1 for W1. */
  number: number;
  /** What it opens, as a router's link. */
  render: ComponentProps<typeof Button>['render'];
}

/** The work item something belongs to, by its number: it opens it. */
export function WorkItemTag({number, render}: WorkItemTagProps) {
  return (
    <Button
      render={render}
      className="shrink-0 cursor-default bg-chip px-6 py-1 font-mono text-caption text-muted outline-none hover:text-fg focus-visible:outline-1 focus-visible:outline-accent-ink"
    >
      W{number}
    </Button>
  );
}

export interface TestCaseRowProps {
  /** Its number, like 3 for T3. */
  number: number;
  /** What it checks. */
  text: string;
  /** What should happen, faint after what it checks. */
  expected?: string | null;
  /** What the agent said of it, under it: red when it failed. */
  note?: string | null;
  status: TestCaseStatus;
  /** At its end: whose it is, like a WorkItemTag. */
  tag?: ReactNode;
  /**
   * It opens to all of what should happen and what the agent said. Closed,
   * only the note of one that failed shows.
   */
  opens?: boolean;
  className?: string;
}

/**
 * One of a work item's test cases: its mark, its number, what it checks and
 * what should happen, and what the agent said of it under them. As the agent
 * records it, its new mark pops in, and a failing one shakes once; neither
 * on first show.
 */
export function TestCaseRow({
  number,
  text,
  expected,
  note,
  status,
  tag,
  opens = false,
  className,
}: TestCaseRowProps) {
  const [last, setLast] = useState(status);
  const [recorded, setRecorded] = useState(0);
  if (status !== last) {
    setLast(status);
    setRecorded(recorded + 1);
  }
  const mark = MARK[status];
  const changed = recorded > 0;
  const line = (
    <>
      <span className={MARK_COLUMN}>
        <Icon
          key={recorded}
          icon={mark.icon}
          label={mark.label}
          className={cn(
            mark.tone,
            changed &&
              'transition-transform duration-80 motion-safe:starting:scale-80',
            changed && status === 'failed' && 'motion-safe:animate-shake',
          )}
        />
      </span>
      <span className={cn(NUMBER_COLUMN, 'text-faint')}>T{number}</span>
      {/* Cut only once what should happen has given all its room. */}
      <span className="truncate text-body text-fg group-data-open:whitespace-normal">
        {text}
      </span>
      {expected && (
        <span className="min-w-0 shrink-9999 truncate pl-8 text-small text-faint group-data-open:hidden">
          · {expected}
        </span>
      )}
    </>
  );
  const said = note && (
    <p
      className={cn(
        UNDER_WORDS,
        'font-mono text-small',
        status === 'failed' ? 'text-failed' : 'text-muted',
      )}
    >
      {note}
    </p>
  );
  if (!opens) {
    return (
      <div className={cn('flex flex-col gap-4 py-4 select-text', className)}>
        <div className="flex min-w-0 items-center">
          {line}
          {tag && <span className="flex-1" />}
          {tag}
        </div>
        {said}
      </div>
    );
  }
  return (
    <Collapsible className={cn('flex flex-col py-4', className)}>
      <div className="flex min-w-0 items-center gap-20 hover:bg-hover">
        <CollapsibleTrigger className="group flex min-w-0 flex-1 cursor-default items-center text-left outline-none focus-visible:outline-1 focus-visible:outline-accent-ink">
          {line}
        </CollapsibleTrigger>
        {tag}
      </div>
      <CollapsiblePanel className="h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-180 ease-out data-ending-style:h-0 data-ending-style:duration-120 data-ending-style:ease-in data-starting-style:h-0">
        <div className="flex flex-col gap-4 pt-4 select-text">
          {expected && (
            <p className={cn(UNDER_WORDS, 'text-small text-muted')}>
              Expected: {expected}
            </p>
          )}
          {status !== 'failed' && said}
        </div>
      </CollapsiblePanel>
      {status === 'failed' && said && <div className="pt-4">{said}</div>}
    </Collapsible>
  );
}
