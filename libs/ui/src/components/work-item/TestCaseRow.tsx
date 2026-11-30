import {CircleX, type LucideIcon, Square, SquareCheck} from 'lucide-react';
import {useState} from 'react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';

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
  return (
    <div className={cn('flex flex-col gap-4 py-4', className)}>
      <div className="flex min-w-0 items-center gap-8">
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
        <span className="font-mono text-small text-faint">T{number}</span>
        <span
          className={cn(
            'shrink-0 text-body',
            status === 'untested' ? 'text-muted' : 'text-fg',
          )}
        >
          {text}
        </span>
        {expected && (
          <span className="truncate text-small text-faint">· {expected}</span>
        )}
      </div>
      {note && (
        <p
          className={cn(
            'pl-20 font-mono text-small',
            status === 'failed' ? 'text-failed' : 'text-muted',
          )}
        >
          {note}
        </p>
      )}
    </div>
  );
}
