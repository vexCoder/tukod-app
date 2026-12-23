import {Button} from '@ui-sdk/react/button';
import {Play, Square} from 'lucide-react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';

export interface AgentSwitchProps {
  /** The named agent, like `Build`. */
  name: string;
  /** It runs, so this stops it. Otherwise it continues it. */
  running: boolean;
  /** Return a Promise to ignore presses until it settles. */
  onClick: () => unknown;
  className?: string;
}

/**
 * Stops an agent that runs, or continues one that stopped before it was
 * done. A solid icon that is always there; its words are its tooltip.
 */
export function AgentSwitch({
  name,
  running,
  onClick,
  className,
}: AgentSwitchProps) {
  const does = `${running ? 'Stop' : 'Continue'} ${name}`;
  return (
    <Button
      aria-label={does}
      title={does}
      onClick={onClick}
      className={cn(
        'relative inline-flex size-20 shrink-0 cursor-default items-center justify-center text-muted outline-none transition-colors duration-120 hover:text-fg focus-visible:outline-1 focus-visible:outline-accent-ink',
        className,
      )}
    >
      <Icon icon={running ? Square : Play} size={12} className="fill-current" />
    </Button>
  );
}
