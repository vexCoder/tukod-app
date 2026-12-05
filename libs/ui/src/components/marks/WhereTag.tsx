import {Button} from '@ui-sdk/react/button';
import {MapPin, X} from 'lucide-react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';

export interface WhereTagProps {
  /** The screen, like `Board` or `Overview`. */
  place: string;
  /** What on it, like `TUK-12`, or a fact's key. */
  on?: string;
  /** `on` is a key, shown mono. */
  code?: boolean;
  /** Shows an × that drops it, as in the composer. */
  onRemove?: () => unknown;
  className?: string;
}

/** Where the person was when they wrote a message, like "on TUK-12 · Board". */
export function WhereTag({
  place,
  on,
  code,
  onRemove,
  className,
}: WhereTagProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-4 text-caption text-faint transition duration-180 starting:opacity-0 motion-safe:starting:translate-y-2',
        className,
      )}
    >
      <Icon icon={MapPin} size={12} />
      <span>
        on{' '}
        {on !== undefined && (
          <>
            <span className={cn(code && 'font-mono text-muted')}>{on}</span>
            {' · '}
          </>
        )}
        {place}
      </span>
      {onRemove && (
        <Button
          aria-label="Don't say where you are"
          onClick={onRemove}
          className="inline-flex outline-none hover:text-muted focus-visible:outline-1 focus-visible:outline-accent-ink"
        >
          <Icon icon={X} size={12} />
        </Button>
      )}
    </span>
  );
}
