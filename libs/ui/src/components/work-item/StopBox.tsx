import {TriangleAlert} from 'lucide-react';
import type {ReactNode} from 'react';
import {cn} from '../../utils/cn';
import {Button} from '../actions/Button';
import {Icon} from '../base/Icon';

export interface StopBoxProps {
  /** What stopped, like `Stopped after 5 rounds`. */
  title: string;
  /** What happened, in words. */
  children: ReactNode;
  /** Faint under the buttons: what each way does. */
  note?: ReactNode;
  /** The first button's words. Defaults to `Keep going`. */
  goLabel?: string;
  /** Goes on with it. */
  onGo: () => unknown;
  /** Lets it be, leaving the task where it is. Without it, no Stop here. */
  onStop?: () => unknown;
  /** Nothing can be pressed, as on a task that can only be read. */
  disabled?: boolean;
  className?: string;
}

/**
 * Something that stopped and waits for you: an orange edge, what happened,
 * and going on or Stop here. It fades in once and stays still.
 */
export function StopBox({
  title,
  children,
  note,
  goLabel = 'Keep going',
  onGo,
  onStop,
  disabled,
  className,
}: StopBoxProps) {
  return (
    <section
      aria-label={title}
      className={cn(
        'flex flex-col gap-10 border border-needs-you bg-raised px-14 py-12 transition-opacity duration-180 starting:opacity-0',
        className,
      )}
    >
      <h2 className="flex items-center gap-8 text-body font-semibold text-fg">
        <Icon icon={TriangleAlert} className="text-needs-you" />
        {title}
      </h2>
      <p className="text-body leading-[1.5] text-fg-soft">{children}</p>
      <div className="flex items-center gap-8">
        <Button kind="primary" disabled={disabled} onClick={onGo}>
          {goLabel}
        </Button>
        {onStop && (
          <Button disabled={disabled} onClick={onStop}>
            Stop here
          </Button>
        )}
      </div>
      {note && <p className="text-small text-faint">{note}</p>}
    </section>
  );
}
