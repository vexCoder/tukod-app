import {Button, cn} from '@tukod/ui';
import {LoaderCircle, Play} from 'lucide-react';
import {useEffect, useState} from 'react';

/** How long it takes to fade out once its agent has started (base). */
const LEAVE_MS = 180;

export interface StartButtonProps {
  /** The work item can start now. */
  shown: boolean;
  /** Starts it, resolving `true` once it started. */
  onStart: () => Promise<boolean>;
}

/**
 * A work item page's Start, at the right end of its title's row: its play
 * turns into a spinner while the agent starts, then it fades out.
 */
export function StartButton({shown, onStart}: StartButtonProps) {
  const [phase, setPhase] = useState<'idle' | 'starting' | 'leaving'>('idle');
  useEffect(() => {
    if (phase !== 'leaving') return;
    const timer = setTimeout(() => setPhase('idle'), LEAVE_MS);
    return () => clearTimeout(timer);
  }, [phase]);
  if (!shown && phase === 'idle') return null;
  return (
    <Button
      kind="primary"
      icon={phase === 'idle' ? Play : LoaderCircle}
      className={cn(
        'shrink-0',
        phase !== 'idle' && '[&>svg:first-of-type]:animate-spin',
        phase === 'leaving' &&
          'pointer-events-none opacity-0 transition-opacity duration-180',
      )}
      onClick={() => {
        if (phase !== 'idle') return;
        setPhase('starting');
        void onStart().then(
          started => setPhase(started ? 'leaving' : 'idle'),
          () => setPhase('idle'),
        );
      }}
    >
      Start
    </Button>
  );
}
