import {TriangleAlert} from 'lucide-react';
import type {ReactNode} from 'react';
import {cn} from '../../utils/cn';
import {Button} from '../actions/Button';
import {Icon} from '../base/Icon';

export interface LoopStopProps {
  /** How many rounds the loop went before it stopped, like 5. */
  rounds: number;
  /** What happened and where the work item is held, ending in the question. */
  children: ReactNode;
  /** Faint under the buttons: what each way does. */
  note?: ReactNode;
  /** Sends what was held back, and lets the loop go on. */
  onKeepGoing: () => unknown;
  /** Drops what was held back, leaving the work item where it is. */
  onStopHere: () => unknown;
  /** Nothing can be pressed, as on a task that can only be read. */
  disabled?: boolean;
  className?: string;
}

/**
 * A loop the workflow stopped, waiting for you: an orange edge, what
 * happened, and Keep going or Stop here. It fades in once and stays still.
 */
export function LoopStop({
  rounds,
  children,
  note,
  onKeepGoing,
  onStopHere,
  disabled,
  className,
}: LoopStopProps) {
  return (
    <section
      aria-label={`Stopped after ${rounds} rounds`}
      className={cn(
        'flex flex-col gap-10 border border-needs-you bg-raised px-14 py-12 transition-opacity duration-180 starting:opacity-0',
        className,
      )}
    >
      <h2 className="flex items-center gap-8 text-body font-semibold text-fg">
        <Icon icon={TriangleAlert} className="text-needs-you" />
        Stopped after {rounds} rounds
      </h2>
      <p className="text-body leading-[1.5] text-fg-soft">{children}</p>
      <div className="flex items-center gap-8">
        <Button kind="primary" disabled={disabled} onClick={onKeepGoing}>
          Keep going
        </Button>
        <Button disabled={disabled} onClick={onStopHere}>
          Stop here
        </Button>
      </div>
      {note && <p className="text-small text-faint">{note}</p>}
    </section>
  );
}
