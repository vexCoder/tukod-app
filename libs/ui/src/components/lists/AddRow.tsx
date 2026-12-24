import {Button} from '@ui-sdk/react/button';
import {Plus} from 'lucide-react';
import {useContext} from 'react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';
import {InGroup} from './in-group';

export interface AddRowProps {
  /** What it adds, like `Add label` or `New task`. */
  label: string;
  /** Opens the new thing's editor, or its dialog, where the row is. */
  onAdd: () => unknown;
  className?: string;
}

/**
 * The last item of a list you can add to, at the end of the group the new
 * thing lands in: a row like the others, 38 high with their insets, its +
 * where their icons are and its faint words where their titles start.
 */
export function AddRow({label, onAdd, className}: AddRowProps) {
  const inGroup = useContext(InGroup);
  return (
    <Button
      onClick={onAdd}
      className={cn(
        'group flex h-row w-full cursor-default items-center gap-12 pr-20 text-left text-faint outline-none transition-colors duration-120 hover:bg-hover hover:text-fg-soft focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-accent-ink',
        inGroup ? 'pl-40' : 'pl-20',
        className,
      )}
    >
      {/* A 12 plus in a 14 box, so it lines up with the rows' icons. */}
      <span className="flex size-14 shrink-0 items-center justify-center">
        <Icon icon={Plus} size={12} />
      </span>
      <span className="truncate text-body">{label}</span>
    </Button>
  );
}
