import {Button} from '@ui-sdk/react/button';
import {ArrowUp} from 'lucide-react';
import {Icon} from '../base/Icon';

export interface NewAboveProps {
  /** How much came on top while reading further down. */
  count: number;
  /** Goes up to it. */
  onClick: () => void;
}

/** What came on top while reading further down, like `2 new`, to go up to it. */
export function NewAbove({count, onClick}: NewAboveProps) {
  return (
    <Button
      onClick={onClick}
      className="inline-flex h-24 cursor-default items-center gap-6 bg-accent px-10 text-small font-semibold text-on-accent shadow-menu outline-none focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent-ink"
    >
      <Icon icon={ArrowUp} size={12} />
      {count} new
    </Button>
  );
}
