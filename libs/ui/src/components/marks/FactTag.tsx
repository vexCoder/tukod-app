import {Button} from '@ui-sdk/react/button';
import {ScrollText, X} from 'lucide-react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';

export interface FactTagProps {
  /** The fact's key, like `rule.no-xero`. */
  factKey: string;
  /** Shows an × that drops it, as in the composer. */
  onRemove?: () => unknown;
  className?: string;
}

/**
 * The fact a message asks about, as Ask the chat put it: its key in mono on
 * a thin edge, above the words (design/tukod.figcraft, Chips and marks ›
 * Fact tag). The page the person was on never shows.
 */
export function FactTag({factKey, onRemove, className}: FactTagProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-6 border border-edge px-7 py-2 text-muted transition duration-180 starting:opacity-0 motion-safe:starting:translate-y-2',
        className,
      )}
    >
      <Icon icon={ScrollText} size={12} />
      <span className="font-mono text-caption">{factKey}</span>
      {onRemove && (
        <Button
          aria-label="Don't ask about it"
          onClick={onRemove}
          className="inline-flex text-faint outline-none hover:text-muted focus-visible:outline-1 focus-visible:outline-accent-ink"
        >
          <Icon icon={X} size={12} />
        </Button>
      )}
    </span>
  );
}
