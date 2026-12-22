import {Button} from '@ui-sdk/react/button';
import {Plus} from 'lucide-react';
import {Icon} from '../base/Icon';

export interface AddCardProps {
  onClick: () => unknown;
  label?: string;
}

/** Under a column's cards: adds a task there. */
export function AddCard({onClick, label = 'New task'}: AddCardProps) {
  return (
    <Button
      onClick={onClick}
      className="flex cursor-default items-center gap-6 px-4 py-6 text-small text-faint outline-none hover:text-muted focus-visible:text-fg-soft"
    >
      <Icon icon={Plus} size={12} />
      {label}
    </Button>
  );
}
