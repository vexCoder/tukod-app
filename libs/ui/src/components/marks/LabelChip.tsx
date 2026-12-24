import {Button} from '@ui-sdk/react/button';
import {X} from 'lucide-react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';
import {Count} from './Count';

export interface LabelProps {
  /** The label's name, like `auth`. */
  name: string;
  /** How many use it, faint after its name. */
  count?: number;
  /** Outlined instead of filled, for beside a rule. */
  quiet?: boolean;
  /** Shows an × that takes the label off. */
  onRemove?: () => unknown;
  className?: string;
}

/** A project's label: filled on cards and properties, quiet beside a rule. */
export function LabelChip({
  name,
  count,
  quiet,
  onRemove,
  className,
}: LabelProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-6 px-8 py-1 text-small',
        quiet ? 'border border-edge text-muted' : 'bg-chip text-fg-soft',
        className,
      )}
    >
      {name}
      {count !== undefined && (
        <Count value={count} className="text-caption text-faint" />
      )}
      {onRemove && (
        <Button
          aria-label={`Remove ${name}`}
          onClick={onRemove}
          className="inline-flex text-faint outline-none hover:text-muted focus-visible:outline-1 focus-visible:outline-accent-ink"
        >
          <Icon icon={X} size={12} />
        </Button>
      )}
    </span>
  );
}
